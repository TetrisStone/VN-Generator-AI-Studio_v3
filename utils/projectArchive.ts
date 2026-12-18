import JSZip from 'jszip';
import {
  dataUrlToBlob,
  detectAssetKind,
  extensionToMime,
  getAssetBlob,
  getAssetRecord,
  isSupportedAssetExtension,
  mimeToExtension,
  saveAsset,
} from './assetStore';
import { mediaRefsOf, ProjectData } from './projects';
import { invalidateRigbyCache, RIGBY_MIME } from './rigbyLoader';
import { invalidateAnimationCache } from './retargetAnimation';
import { invalidateGlbBufferCache } from './gltfLoader';
import { FBX_MIME } from './assetStore';

const IMPORT_BATCH_SIZE = 12;

export interface ProjectArchiveExportResult {
  zip: JSZip;
  exportedAssetIds: string[];
  missingAssetIds: string[];
}

export interface ProjectArchiveImportResult {
  data: ProjectData;
  importedMediaCount: number;
  skippedMediaFiles: string[];
}

const resolveExportExtension = (id: string, mime: string, kind?: 'image' | 'audio' | 'video' | 'model'): string => {
  const cleanMime = (mime || '').split(';')[0].trim().toLowerCase();
  if (
    cleanMime === RIGBY_MIME ||
    (id.startsWith('rig2d_') &&
      (!cleanMime || cleanMime === 'application/zip' || cleanMime === 'application/x-zip-compressed' || cleanMime === 'application/octet-stream'))
  ) {
    return 'rigby';
  }
  if (
    cleanMime === FBX_MIME ||
    cleanMime === 'application/x-fbx' ||
    (id.startsWith('anim3d_') && (!cleanMime || cleanMime === 'application/octet-stream'))
  ) {
    return 'fbx';
  }
  return mimeToExtension(cleanMime, kind);
};

const toZipPayload = async (blob: Blob): Promise<Blob | ArrayBuffer> =>
  typeof FileReader !== 'undefined' ? blob : await blob.arrayBuffer();

/**
 * Builds a project export ZIP containing `project.json` and, when `includeMedia` is true,
 * all referenced binary assets under `assets/<id>.<ext>`.
 */
export const buildProjectExportZip = async (
  data: ProjectData,
  includeMedia: boolean = true
): Promise<ProjectArchiveExportResult> => {
  const zip = new JSZip();
  zip.file('project.json', JSON.stringify(data, null, 2), { compression: 'DEFLATE' });

  const exportedAssetIds: string[] = [];
  const missingAssetIds: string[] = [];

  if (includeMedia) {
    const ownMedia = await mediaRefsOf(data);
    const assetsFolder = zip.folder('assets');
    if (assetsFolder) {
      const assetIds = Array.from(ownMedia);
      for (const id of assetIds) {
        const rec = await getAssetRecord(id);
        if (rec?.blob) {
          const ext = resolveExportExtension(id, rec.mime, rec.kind);
          assetsFolder.file(`${id}.${ext}`, await toZipPayload(rec.blob), { compression: 'STORE' });
          exportedAssetIds.push(id);
          continue;
        }
        const fallbackBlob = await getAssetBlob(id);
        if (fallbackBlob) {
          const mime = fallbackBlob.type || (id.startsWith('rig2d_') ? RIGBY_MIME : 'application/octet-stream');
          const ext = resolveExportExtension(id, mime, detectAssetKind(mime));
          assetsFolder.file(`${id}.${ext}`, await toZipPayload(fallbackBlob), { compression: 'STORE' });
          exportedAssetIds.push(id);
        } else {
          missingAssetIds.push(id);
        }
      }
    }
  }

  return { zip, exportedAssetIds, missingAssetIds };
};

const readTextFromInput = async (input: Blob | ArrayBuffer | Uint8Array): Promise<string> => {
  if (input instanceof Blob) {
    if (typeof input.text === 'function') {
      return await input.text();
    }
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve((e.target?.result as string) || '');
      reader.onerror = reject;
      reader.readAsText(input);
    });
  }
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  return new TextDecoder('utf-8').decode(bytes);
};

/**
 * Parses a `.zip` or legacy `.json` project archive, importing all media entries
 * (including `.rigby` Live2D rigs, 3D GLBs, images, audio, and videos) into IndexedDB.
 */
export const importProjectArchive = async (
  input: Blob | ArrayBuffer | Uint8Array,
  fileName: string = 'project.zip'
): Promise<ProjectArchiveImportResult> => {
  if (!fileName.toLowerCase().endsWith('.zip')) {
    const content = await readTextFromInput(input);
    return {
      data: JSON.parse(content),
      importedMediaCount: 0,
      skippedMediaFiles: [],
    };
  }

  const zip = new JSZip();
  const unzipped = await zip.loadAsync(input);

  const projectFile = unzipped.file('project.json');
  if (!projectFile) throw new Error('project.json not found in ZIP.');
  const content = await projectFile.async('text');
  const data = JSON.parse(content) as ProjectData;

  const mediaEntries: Array<{ filename: string; zipObj: JSZip.JSZipObject }> = [];
  for (const zipPath of Object.keys(unzipped.files)) {
    const zipObj = unzipped.files[zipPath];
    if (zipObj.dir) continue;
    if (zipPath.startsWith('__MACOSX/') || zipPath.includes('/__MACOSX/')) continue;
    const filename = zipPath.split('/').pop();
    if (!filename || filename === 'project.json' || filename.startsWith('._')) continue;
    mediaEntries.push({ filename, zipObj });
  }

  let importedMediaCount = 0;
  const skippedMediaFiles: string[] = [];

  for (let i = 0; i < mediaEntries.length; i += IMPORT_BATCH_SIZE) {
    const batch = mediaEntries.slice(i, i + IMPORT_BATCH_SIZE);
    await Promise.all(
      batch.map(async ({ filename, zipObj }) => {
        try {
          if (filename.endsWith('.txt')) {
            const id = filename.slice(0, -4);
            const text = (await zipObj.async('text')).trim();
            if (text.length > 0) {
              const blob = text.startsWith('data:')
                ? dataUrlToBlob(text)
                : new Blob([text], { type: 'text/plain' });
              await saveAsset(id, blob);
              importedMediaCount++;
            }
          } else if (filename.includes('___') && filename.endsWith('.bin')) {
            const baseName = filename.slice(0, -4);
            const sepIdx = baseName.indexOf('___');
            if (sepIdx > 0) {
              const id = baseName.slice(0, sepIdx);
              const mimeType = baseName.slice(sepIdx + 3).replace('_', '/');
              const bytes = await zipObj.async('uint8array');
              if (bytes && bytes.byteLength > 0) {
                await saveAsset(id, new Blob([bytes], { type: mimeType }), {
                  mime: mimeType,
                  kind: detectAssetKind(mimeType),
                });
                importedMediaCount++;
              }
            }
          } else {
            const dotIdx = filename.lastIndexOf('.');
            const ext = dotIdx > 0 ? filename.slice(dotIdx + 1).toLowerCase() : '';
            if (ext && isSupportedAssetExtension(ext)) {
              const id = filename.slice(0, dotIdx);
              const mimeType = extensionToMime(ext);
              const bytes = await zipObj.async('uint8array');
              if (bytes && bytes.byteLength > 0) {
                await saveAsset(id, new Blob([bytes], { type: mimeType }), {
                  mime: mimeType,
                  kind: detectAssetKind(mimeType),
                });
                importedMediaCount++;
              }
            } else if (ext === 'bin' && dotIdx > 0) {
              const id = filename.slice(0, dotIdx);
              const bytes = await zipObj.async('uint8array');
              if (bytes && bytes.byteLength > 0) {
                await saveAsset(id, new Blob([bytes], { type: 'application/octet-stream' }));
                importedMediaCount++;
              }
            } else {
              skippedMediaFiles.push(filename);
              console.warn('Skipped unrecognized media file in project ZIP:', filename);
            }
          }
        } catch (err) {
          console.error('Error importing media file:', filename, err);
        }
      })
    );
  }

  // Ensure any updated/replaced .rigby rigs, GLB buffers & 3D animations are reloaded fresh instead of serving stale cache entries
  invalidateRigbyCache();
  invalidateAnimationCache();
  invalidateGlbBufferCache();

  console.log(`Successfully imported ${importedMediaCount} media files into IndexedDB assets store.`);
  return { data, importedMediaCount, skippedMediaFiles };
};
