// The bowling ball's picture, rasterized at boot: three slots side by side (base, spin stripes, shine). It is loaded
// while GameKit itself is still loading, so this module imports nothing that reads GameKit.
import { RequiredAsset } from '../core/required-asset.js';
import { RallyLocale } from '../i18n/locale.js';
export class BowlingBallArt {
    static async loadBowlingBallImage() {
        const manifest = new URL('manifest.json', ROOT);
        const entry = await RequiredAsset.requireAsset(manifest, async () => {
            const response = await RequiredAsset.fetchAsset(manifest, { cache: 'no-store' });
            const entry = (await response.json())?.assets?.['ball.svg'];
            if (!Number.isSafeInteger(entry?.bytes) || !/^[a-f0-9]{64}$/.test(entry.sha256 || ''))
                throw new Error(RallyLocale.t('멜론볼 그림 목록이 올바르지 않습니다.'));
            return entry;
        });
        return RequiredAsset.requireAsset(FILE, async () => {
            const response = await RequiredAsset.fetchAsset(FILE, { cache: 'no-cache' });
            const bytes = await response.arrayBuffer();
            const hash = Array.from(
                new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
                (v) => v.toString(16).padStart(2, '0'),
            ).join('');
            if (bytes.byteLength !== entry.bytes || hash !== entry.sha256)
                throw new Error(RallyLocale.t('멜론볼 그림 무결성 오류'));
            const url = URL.createObjectURL(new Blob([bytes], { type: 'image/svg+xml' }));
            try {
                const image = new Image();
                image.src = url;
                await image.decode();
                const canvas = document.createElement('canvas');
                canvas.width = BALL_PICTURE_SLOT * 3;
                canvas.height = BALL_PICTURE_SLOT;
                canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
                return canvas;
            } finally {
                URL.revokeObjectURL(url);
            }
        });
    }
}

const ROOT = new URL('../../assets/sprites/melon-ball/', import.meta.url);
const FILE = new URL('ball.svg', ROOT);
export const BALL_PICTURE_SLOT = 232;
