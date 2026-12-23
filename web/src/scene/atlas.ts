import { Assets, Sprite, type Spritesheet, type Texture } from 'pixi.js';

/** The atlas is drawn at 3x; its `scale` makes every texture report world pixels. */
let sheet: Spritesheet;

export async function loadArt(): Promise<void> {
  await Promise.all([
    Assets.load<Spritesheet>('/atlas.json').then((loaded) => {
      sheet = loaded;
      sheet.textureSource.autoGenerateMipmaps = true;
    }),
    document.fonts.load('32px "Lilita One"'),
  ]);
}

export function texture(name: string): Texture {
  const found = sheet.textures[name];
  if (!found) throw new Error(`no sprite called ${name}`);
  return found;
}

/** A sprite in world pixels with its anchor given in world pixels from the top left. */
export function part(name: string, anchorX?: number, anchorY?: number): Sprite {
  const sprite = new Sprite(texture(name));
  if (anchorX === undefined || anchorY === undefined) {
    sprite.anchor.set(0.5);
  } else {
    sprite.anchor.set(
      anchorX / sprite.texture.width,
      anchorY / sprite.texture.height,
    );
  }
  return sprite;
}
