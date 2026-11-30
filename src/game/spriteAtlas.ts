export type SpriteKey =
  | 'char_J'
  | 'char_N'
  | 'char_P'
  | 'char_S'
  | 'char_M'
  | 'char_K'
  | 'char_L'
  | 'sheet_J'
  | 'sheet_N'
  | 'sheet_P'
  | 'sheet_S'
  | 'sheet_M'
  | 'sheet_K'
  | 'sheet_L'
  | 'fight_J'
  | 'fight_N'
  | 'fight_P'
  | 'fight_S'
  | 'fight_M'
  | 'fight_K'
  | 'fight_L'
  | 'fight_M_anime'
  | 'scooter_red'
  | 'scooter_red_drive'
  | 'scooter_red_front'
  | 'scooter_white'
  | 'scooter_white_drive'
  | 'scooter_white_front'
  | 'ride_red'
  | 'ride_white'
  | 'jungle_canopy'
  | 'jungle_ferns'
  | 'manu_home_bg'
  | 'manu_home_chill';

const SPRITE_PATHS: Record<SpriteKey, string> = {
  char_J: '/assets/sprites/char_J.png',
  char_N: '/assets/sprites/char_N.png',
  char_P: '/assets/sprites/char_P.png',
  char_S: '/assets/sprites/char_S.png',
  char_M: '/assets/sprites/char_M.png',
  char_K: '/assets/sprites/char_K.png',
  char_L: '/assets/sprites/char_L.png',
  sheet_J: '/assets/sprites/sheet_J.png',
  sheet_N: '/assets/sprites/sheet_N.png',
  sheet_P: '/assets/sprites/sheet_P.png',
  sheet_S: '/assets/sprites/sheet_S.png',
  sheet_M: '/assets/sprites/sheet_M.png',
  sheet_K: '/assets/sprites/fight_K.png',
  sheet_L: '/assets/sprites/fight_L.png',
  fight_J: '/assets/sprites/fight_J.png',
  fight_N: '/assets/sprites/fight_N.png',
  fight_P: '/assets/sprites/fight_P.png',
  fight_S: '/assets/sprites/fight_S.png',
  fight_M: '/assets/sprites/fight_M.png',
  fight_K: '/assets/sprites/fight_K.png',
  fight_L: '/assets/sprites/fight_L.png',
  fight_M_anime: '/assets/sprites/fight_M_anime.png',
  scooter_red: '/assets/sprites/scooter_red.png',
  scooter_red_drive: '/assets/sprites/scooter_red_drive.png',
  scooter_red_front: '/assets/sprites/scooter_red_front.png',
  scooter_white: '/assets/sprites/scooter_white.png',
  scooter_white_drive: '/assets/sprites/scooter_white_drive.png',
  scooter_white_front: '/assets/sprites/scooter_white_front.png',
  ride_red: '/assets/sprites/ride_red.png',
  ride_white: '/assets/sprites/ride_white.png',
  jungle_canopy: '/assets/sprites/jungle_canopy.png',
  jungle_ferns: '/assets/sprites/jungle_ferns.png',
  manu_home_bg: '/assets/sprites/manu_home_bg.png',
  manu_home_chill: '/assets/sprites/manu_home_chill.png',
};

const CORE_PRELOAD_KEYS: readonly SpriteKey[] = [
  'char_J',
  'char_N',
  'char_P',
  'char_S',
  'char_M',
  'char_K',
  'char_L',
  'fight_J',
  'fight_N',
  'fight_P',
  'fight_S',
  'fight_M',
  'fight_K',
  'fight_L',
  'fight_M_anime',
  'jungle_canopy',
  'jungle_ferns',
];

class SpriteAtlas {
  private images = new Map<SpriteKey, HTMLImageElement>();
  private flashCache = new Map<SpriteKey, HTMLCanvasElement>();
  private started = false;

  public preloadAll(): void {
    if (this.started || typeof Image === 'undefined') return;
    this.started = true;
    CORE_PRELOAD_KEYS.forEach((key) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = SPRITE_PATHS[key];
      img.onload = () => {
        this.images.set(key, img);
      };
    });
  }

  public get(key: SpriteKey): HTMLImageElement | null {
    const img = this.images.get(key);
    if (!img || !img.complete || img.naturalWidth === 0) return null;
    return img;
  }

  public getFlashSilhouette(key: SpriteKey): HTMLCanvasElement | null {
    const cached = this.flashCache.get(key);
    if (cached) return cached;
    const img = this.get(key);
    if (!img || typeof document === 'undefined') return null;

    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    this.flashCache.set(key, c);
    return c;
  }
}

export const spriteAtlas = new SpriteAtlas();
