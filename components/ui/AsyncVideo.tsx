import React, { useEffect, useRef } from 'react';
import { useAssetUrl } from './useAssetUrl';

interface AsyncVideoProps extends React.VideoHTMLAttributes<HTMLVideoElement> {
    src: string | null | undefined;
}

export const AsyncVideo: React.FC<AsyncVideoProps> = ({ src, className, autoPlay, ...props }) => {
    const videoSrc = useAssetUrl(src);
    const videoRef = useRef<HTMLVideoElement | null>(null);

    useEffect(() => {
        const el = videoRef.current;
        if (!el || !videoSrc || !autoPlay) return;
        const p = el.play();
        if (p && typeof p.catch === 'function') {
            p.catch(() => {
                // Browser autoplay policy blocked unmuted playback -> retry muted so video still plays
                if (videoRef.current) {
                    videoRef.current.muted = true;
                    videoRef.current.play().catch(() => {});
                }
            });
        }
    }, [videoSrc, autoPlay]);

    if (!videoSrc) {
        return null;
    }

    return <video ref={videoRef} src={videoSrc} autoPlay={autoPlay} className={className} {...props} />;
};
