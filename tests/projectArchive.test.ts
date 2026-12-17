import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { closeDB, getDB, IMAGES_STORE } from '../utils/db';
import {
  FBX_MIME,
  getAssetBlob,
  getAssetRecord,
  listAssetIds,
  saveAsset,
} from '../utils/assetStore';
import { buildProjectExportZip, importProjectArchive } from '../utils/projectArchive';
import { inspectRigbyBlob, RIGBY_MIME } from '../utils/rigbyLoader';
import { LEGACY_PROJECT_ID, ProjectData, saveProjectFields, saveRegistry } from '../utils/projects';
import { analyzeStorage, scanAllProjectReferences } from '../utils/storageMaintenance';

const resetDatabase = async (): Promise<void> => {
  await closeDB();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('VNCreatorDB');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
};

const createMinimalRigbyBlob = async (): Promise<Blob> => {
  const zip = new JSZip();
  zip.file(
    'project.json',
    JSON.stringify({
      name: 'ElaraLive2D',
      bones: [{ name: 'root', parent: null, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }],
      slots: [{ name: 'body', bone: 0, attachment: 'body', attachments: [{ name: 'body', type: 'region', width: 100, height: 100 }] }],
      animations: [
        { name: 'breathe', duration: 2, bones: [], slots: [] },
        { name: 'breathe_smile', duration: 2, bones: [], slots: [] },
        { name: 'talk', duration: 0.4, bones: [], slots: [] },
      ],
    })
  );
  zip.file('images/body.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  return new Blob([bytes], { type: RIGBY_MIME });
};

const putLegacyImage = async (id: string, value: string): Promise<void> => {
  const db = await getDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IMAGES_STORE, 'readwrite');
    const req = tx.objectStore(IMAGES_STORE).put(value, id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
};

describe('Project ZIP Export & Import Round-Trip', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('exports and re-imports Live2D (.rigby), character aiInstructions, all media types, enemies, and dungeons cleanly', async () => {
    const rigbyId = 'rig2d_elara-001';
    const coverId = 'cover-img-1';
    const portraitId = 'char-portrait-1';
    const poutImgId = 'char-pout-1';
    const charGlbId = 'model3d_elara-1';
    const enemyPortraitId = 'enemy-portrait-1';
    const enemyGlbId = 'enemy_glb_1';
    const npcPortraitId = 'npc-portrait-1';
    const bgmOpusId = 'bgm-opus-1';
    const battleBgmAacId = 'bgm-aac-1';
    const webmAudioId = 'bgm-weba-1';
    const introMkvId = 'video-mkv-1';
    const finisherM4vId = 'video-m4v-1';
    const zoneOgvId = 'video-ogv-1';
    const animFbxId = 'anim3d_sit-idle-1';
    const otherProjectAssetId = 'other-project-unused-1';

    const rigbyBlob = await createMinimalRigbyBlob();
    const rigbyBytes = new Uint8Array(await rigbyBlob.arrayBuffer());
    const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00]);
    const glbBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00]);
    const fbxBytes = new TextEncoder().encode('Kaydara FBX Binary  \0\x1a\0');
    const audioBytes = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02]);
    const videoBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]);

    await saveAsset(rigbyId, rigbyBlob, { kind: 'model', mime: RIGBY_MIME });
    await saveAsset(coverId, new Blob([webpBytes], { type: 'image/webp' }), { kind: 'image', mime: 'image/webp' });
    await saveAsset(portraitId, new Blob([webpBytes], { type: 'image/webp' }), { kind: 'image', mime: 'image/webp' });
    await saveAsset(poutImgId, new Blob([webpBytes], { type: 'image/webp' }), { kind: 'image', mime: 'image/webp' });
    await saveAsset(charGlbId, new Blob([glbBytes], { type: 'model/gltf-binary' }), { kind: 'model', mime: 'model/gltf-binary' });
    await saveAsset(enemyPortraitId, new Blob([webpBytes], { type: 'image/webp' }), { kind: 'image', mime: 'image/webp' });
    await saveAsset(enemyGlbId, new Blob([glbBytes], { type: 'model/gltf-binary' }), { kind: 'model', mime: 'model/gltf-binary' });
    await saveAsset(npcPortraitId, new Blob([webpBytes], { type: 'image/webp' }), { kind: 'image', mime: 'image/webp' });
    await saveAsset(bgmOpusId, new Blob([audioBytes], { type: 'audio/opus' }), { kind: 'audio', mime: 'audio/opus' });
    await saveAsset(battleBgmAacId, new Blob([audioBytes], { type: 'audio/aac' }), { kind: 'audio', mime: 'audio/aac' });
    await saveAsset(webmAudioId, new Blob([audioBytes], { type: 'audio/webm' }), { kind: 'audio', mime: 'audio/webm' });
    await saveAsset(introMkvId, new Blob([videoBytes], { type: 'video/x-matroska' }), { kind: 'video', mime: 'video/x-matroska' });
    await saveAsset(finisherM4vId, new Blob([videoBytes], { type: 'video/x-m4v' }), { kind: 'video', mime: 'video/x-m4v' });
    await saveAsset(zoneOgvId, new Blob([videoBytes], { type: 'video/ogg' }), { kind: 'video', mime: 'video/ogg' });
    await saveAsset(animFbxId, new Blob([fbxBytes], { type: FBX_MIME }), { kind: 'model', mime: FBX_MIME });
    await saveAsset(otherProjectAssetId, new Blob([webpBytes], { type: 'image/webp' }), { kind: 'image', mime: 'image/webp' });

    const projectData: ProjectData = {
      worldInfo: {
        projectMeta: { title: 'Chroniken von Aethel', coverImageId: coverId },
        description: 'Eine dunkle Fantasy-Welt.',
        factions: [{ id: 'f1', name: 'Gilde', description: 'Die alte Gilde.' }],
        loreLocations: [{ id: 'l1', name: 'Zitadelle', description: 'Hoch im Norden.' }],
        llmProvider: 'openai',
        openaiReasoningEffort: 'low',
        openaiTemperature: 0.9,
        openaiPresencePenalty: 0.4,
        openaiMinP: 0.01,
        openaiMaxTokens: 8192,
      },
      chapters: [{ id: 'ch1', name: 'Kapitel 1', description: 'Auftakt', order: 1 }],
      characters: [
        {
          id: 'char-elara',
          name: 'Elara',
          defaultDescription: 'Scharfsinnige Magierin',
          aiInstructions: 'Spricht stets knapp und ironisch.\nVerrät das Siegel-Geheimnis niemals vor Stufe 3.',
          lore: 'Wuchs in der Zitadelle auf.',
          rpgColor: '#8b5cf6',
          imageSrc: portraitId,
          emotions: { pout: poutImgId },
          mapSpriteSrc: null,
          model3dSrc: charGlbId,
          rig2dSrc: rigbyId,
          rig2dScale: 1.15,
          rig2dOffsetY: -0.06,
          rig2dEmotionMap: { happy: 'breathe_smile' },
          rig2dTalkAnim: 'talk',
          battleVideos: {
            rg18: { executer: [finisherM4vId], victim: [] },
            explicit: { executer: [], victim: [] },
          },
        },
      ],
      enemies: [
        {
          id: 'enemy-1',
          name: 'Eisenwächter',
          archetype: 'guard',
          tier: 2,
          portraitSrc: enemyPortraitId,
          model3dSrc: enemyGlbId,
          battleStats: { maxHp: 120, atk: 20, def: 15, ini: 4 },
          battleVideos: {
            rg18: { executer: [], victim: [finisherM4vId] },
          },
        },
      ],
      scenes: [
        {
          id: 'sc1',
          chapterId: 'ch1',
          name: 'Am Tor',
          backgroundSrc: null,
          introVideoSrc: introMkvId,
          bgmUrl: bgmOpusId,
          description: 'Nebel liegt über dem Tor.',
          aiInstructions: 'Halte die Spannung hoch und unterbrich den Dialog nicht vorzeitig.',
          goal: 'Das Tor öffnen',
          characters: [{ characterId: 'char-elara', startOnStage: true }],
        },
      ],
      maps: [{ id: 'map1', name: 'Weltkarte', backgroundSrc: null, bgmUrl: webmAudioId, spots: [] }],
      dungeonProjects: [
        {
          id: 'd1',
          name: 'Dorfplatz',
          sections: [
            {
              id: 'root',
              name: 'Platz',
              atmosphere: { preset: 'golden_hour', bloomStrength: 0.35, particleStyle: 'fireflies' },
            },
          ],
          chunkLibrary: [],
          placedChunks: [],
          placedProps: [],
          placedZones: [
            {
              id: 'z1',
              kind: 'event',
              worldX: 0,
              worldZ: 0,
              rotationY: 0,
              width: 2,
              depth: 2,
              height: 2,
              triggerMode: 'walk_in',
              videoSrc: zoneOgvId,
            },
          ],
          placedLights: [],
          npcLibrary: [],
          placedNpcs: [
            {
              id: 'npc1',
              kind: 'npc',
              libraryId: 'lib1',
              col: 1,
              row: 1,
              rotationY: 0,
              npcName: 'Schmied',
              npcAiInstructions: 'Redet nur über Waffen und Preise.',
              npcPortraitSrc: npcPortraitId,
              behaviorMode: 'sit',
              sitClipOverride: `global:${animFbxId}|Sitting Idle`,
            },
          ],
          bgmUrl: bgmOpusId,
          battleBgmUrl: battleBgmAacId,
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      assets: [
        { id: bgmOpusId, name: 'Tor-Theme', category: 'audio', fileUrl: bgmOpusId, assetType: 'audio', createdAt: 1 },
        { id: introMkvId, name: 'Tor-Intro', category: 'video', fileUrl: introMkvId, assetType: 'video', videoMeta: { rating: 'normal' }, createdAt: 2 },
        {
          id: animFbxId,
          name: 'Sitting Idle',
          category: 'animation_3d',
          fileUrl: animFbxId,
          assetType: '3d_model',
          animationMeta: { format: 'fbx', durationSec: 8.4, boneCount: 65, clipNames: ['mixamo.com'] },
          createdAt: 3,
        },
      ],
    };

    const { zip, exportedAssetIds, missingAssetIds } = await buildProjectExportZip(projectData, true);
    expect(missingAssetIds).toEqual([]);
    expect(exportedAssetIds).toContain(rigbyId);
    expect(exportedAssetIds).not.toContain(otherProjectAssetId);
    expect(zip.file(`assets/${rigbyId}.rigby`)).not.toBeNull();
    expect(zip.file(`assets/${bgmOpusId}.opus`)).not.toBeNull();
    expect(zip.file(`assets/${battleBgmAacId}.aac`)).not.toBeNull();
    expect(zip.file(`assets/${webmAudioId}.weba`)).not.toBeNull();
    expect(zip.file(`assets/${introMkvId}.mkv`)).not.toBeNull();
    expect(zip.file(`assets/${finisherM4vId}.m4v`)).not.toBeNull();
    expect(zip.file(`assets/${zoneOgvId}.ogv`)).not.toBeNull();
    expect(zip.file(`assets/${animFbxId}.fbx`)).not.toBeNull();

    // Add macOS junk entries to make sure importer ignores them cleanly
    zip.file('__MACOSX/assets/._rig2d_elara-001.rigby', new Uint8Array([1, 2, 3]));
    zip.file('assets/._ghost.png', new Uint8Array([1, 2, 3]));

    const archiveBytes = await zip.generateAsync({ type: 'uint8array' });

    // Wipe IndexedDB completely to simulate importing on a clean browser
    await resetDatabase();
    expect(await listAssetIds()).toEqual([]);

    const imported = await importProjectArchive(archiveBytes, 'vn-chroniken-2026-12-13.zip');
    expect(imported.skippedMediaFiles).toEqual([]);
    expect(imported.importedMediaCount).toBe(exportedAssetIds.length);

    // 1. Verify Live2D (.rigby) binary & metadata survived intact and is parseable
    const restoredRigbyRec = await getAssetRecord(rigbyId);
    expect(restoredRigbyRec).not.toBeNull();
    expect(restoredRigbyRec!.mime).toBe(RIGBY_MIME);
    expect(restoredRigbyRec!.kind).toBe('model');
    expect(restoredRigbyRec!.bytes).toBe(rigbyBytes.byteLength);

    const restoredRigbyBlob = await getAssetBlob(rigbyId);
    expect(restoredRigbyBlob).not.toBeNull();
    const summary = await inspectRigbyBlob(await restoredRigbyBlob!.arrayBuffer());
    expect(summary.name).toBe('ElaraLive2D');
    expect(summary.animationNames).toEqual(['breathe', 'breathe_smile', 'talk']);
    expect(summary.hasTalk).toBe(true);

    // 2. Verify Character AI playing instructions & Live2D settings survived intact
    const importedChar = imported.data.characters?.[0];
    expect(importedChar.aiInstructions).toBe(
      'Spricht stets knapp und ironisch.\nVerrät das Siegel-Geheimnis niemals vor Stufe 3.'
    );
    expect(importedChar.defaultDescription).toBe('Scharfsinnige Magierin');
    expect(importedChar.lore).toBe('Wuchs in der Zitadelle auf.');
    expect(importedChar.rig2dSrc).toBe(rigbyId);
    expect(importedChar.rig2dScale).toBe(1.15);
    expect(importedChar.rig2dOffsetY).toBe(-0.06);
    expect(importedChar.rig2dEmotionMap).toEqual({ happy: 'breathe_smile' });
    expect(importedChar.rig2dTalkAnim).toBe('talk');

    // 3. Verify scene & NPC AI instructions, enemies, and worldInfo settings
    expect(imported.data.scenes?.[0]?.aiInstructions).toBe(
      'Halte die Spannung hoch und unterbrich den Dialog nicht vorzeitig.'
    );
    expect(imported.data.dungeonProjects?.[0]?.placedNpcs?.[0]?.npcAiInstructions).toBe(
      'Redet nur über Waffen und Preise.'
    );
    expect(imported.data.enemies?.[0]?.model3dSrc).toBe(enemyGlbId);
    expect(imported.data.worldInfo?.openaiReasoningEffort).toBe('low');

    // 4. Verify audio/video formats & kinds survived intact (especially audio/webm -> audio!)
    expect((await getAssetRecord(bgmOpusId))?.kind).toBe('audio');
    expect((await getAssetRecord(bgmOpusId))?.mime).toBe('audio/opus');
    expect((await getAssetRecord(battleBgmAacId))?.kind).toBe('audio');
    expect((await getAssetRecord(battleBgmAacId))?.mime).toBe('audio/aac');
    expect((await getAssetRecord(webmAudioId))?.kind).toBe('audio');
    expect((await getAssetRecord(webmAudioId))?.mime).toBe('audio/webm');
    expect((await getAssetRecord(introMkvId))?.kind).toBe('video');
    expect((await getAssetRecord(introMkvId))?.mime).toBe('video/x-matroska');
    expect((await getAssetRecord(finisherM4vId))?.kind).toBe('video');
    expect((await getAssetRecord(finisherM4vId))?.mime).toBe('video/x-m4v');
    expect((await getAssetRecord(zoneOgvId))?.kind).toBe('video');
    expect((await getAssetRecord(zoneOgvId))?.mime).toBe('video/ogg');
    expect((await getAssetRecord(animFbxId))?.kind).toBe('model');
    expect((await getAssetRecord(animFbxId))?.mime).toBe(FBX_MIME);
    expect(imported.data.dungeonProjects?.[0]?.placedNpcs?.[0]?.sitClipOverride).toBe(
      `global:${animFbxId}|Sitting Idle`
    );
    expect(imported.data.assets?.find((a) => a.id === animFbxId)?.animationMeta?.format).toBe('fbx');

    // 5. Verify storage maintenance scans enemy portraits/GLBs, NPC portraits, and protects .rigby from orphan deletion
    await saveRegistry({
      activeId: LEGACY_PROJECT_ID,
      projects: [{ id: LEGACY_PROJECT_ID, title: 'Chroniken von Aethel', coverImageId: coverId, createdAt: 1, updatedAt: 1 }],
    });
    await saveProjectFields(LEGACY_PROJECT_ID, imported.data);

    const report = await analyzeStorage();
    expect(report.orphaned).toEqual([]);

    const known = new Set(await listAssetIds());
    const scan = await scanAllProjectReferences(known);
    expect(scan.referencedIds.has(rigbyId)).toBe(true);
    expect(scan.imagePresets.get(enemyPortraitId)).toBe('sprite');
    expect(scan.imagePresets.get(npcPortraitId)).toBe('sprite');
    expect(scan.glbTargets.get(enemyGlbId)).toEqual({ role: 'character', maxTextureSize: 1024 });
  });

  it('preserves character aiInstructions and Live2D metadata in Light Export (data only) without packing media binaries', async () => {
    const rigbyId = 'rig2d_light-test';
    await saveAsset(rigbyId, await createMinimalRigbyBlob(), { kind: 'model', mime: RIGBY_MIME });

    const data: ProjectData = {
      worldInfo: { projectMeta: { title: 'Light Test' }, description: '', factions: [], loreLocations: [] },
      characters: [
        {
          id: 'c1',
          name: 'Mira',
          defaultDescription: 'Händlerin',
          aiInstructions: 'Feilscht immer um mindestens 20% Rabatt.',
          lore: 'Kommt aus dem Süden.',
          rpgColor: '#10b981',
          imageSrc: null,
          mapSpriteSrc: null,
          rig2dSrc: rigbyId,
          rig2dScale: 1.25,
        },
      ],
      scenes: [],
      chapters: [],
      maps: [],
      enemies: [],
      dungeonProjects: [],
      assets: [],
    };

    const { zip, exportedAssetIds } = await buildProjectExportZip(data, false);
    expect(exportedAssetIds).toEqual([]);
    expect(Object.keys(zip.files).filter((p) => !zip.files[p].dir)).toEqual(['project.json']);

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const imported = await importProjectArchive(bytes, 'vn-light-test-light.zip');
    expect(imported.importedMediaCount).toBe(0);
    expect(imported.data.characters?.[0]?.aiInstructions).toBe('Feilscht immer um mindestens 20% Rabatt.');
    expect(imported.data.characters?.[0]?.rig2dSrc).toBe(rigbyId);
    expect(imported.data.characters?.[0]?.rig2dScale).toBe(1.25);
  });

  it('still exports unmigrated legacy IMAGES_STORE assets when present', async () => {
    const legacyId = 'legacy-bg-1';
    const pngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    await putLegacyImage(legacyId, pngDataUrl);

    const data: ProjectData = {
      worldInfo: { projectMeta: { title: 'Legacy Export' }, description: '', factions: [], loreLocations: [] },
      scenes: [{ id: 's1', name: 'Intro', backgroundSrc: legacyId, description: '', goal: '', characters: [] }],
    };

    const { zip, exportedAssetIds } = await buildProjectExportZip(data, true);
    expect(exportedAssetIds).toEqual([legacyId]);
    expect(zip.file(`assets/${legacyId}.png`)).not.toBeNull();
  });
});
