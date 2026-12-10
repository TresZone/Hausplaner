"""
Prepares the photo textures of the "Realistisch" view (developer tool, not part of the app).

Input: the 1k JPG maps of each texture from Poly Haven (https://polyhaven.com, CC0), downloaded to a folder
as <asset>_diff.jpg, <asset>_nor_gl.jpg, <asset>_Rough.jpg and <asset>_AO.jpg.
Output: public/textures/v1/<family>/{color,normal,rough}-{1024,512}.jpg and the average color and roughness
of each family, which go into src/catalog/photoTextures.ts (the app tints each material to its own color).

Usage: python3 tools/prepare_textures.py <download folder> [family ...]
(without families: all of them). Needs Pillow and NumPy.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageFilter

# Family in the app -> Poly Haven asset, and whether the color map is stored in grey. Grey photos are
# tinted to any material color; colored ones keep their natural shades and only suit similar colors
# (red bricks from a red brick photo – a light brick from it would get bluish joints).
FAMILIES = {
    'grass': ('leafy_grass', False),
    'asphalt': ('asphalt_01', True),
    'paving': ('brick_pavement_02', True),
    'sidewalk': ('concrete_pavement', True),
    'gravel': ('gravel_stones', True),
    'soil': ('farm_soil', False),
    'plaster': ('painted_plaster_wall', True),
    'brick': ('red_brick', False),
    'brickGrey': ('red_brick', True),
    'concrete': ('concrete_wall_008', True),
    'woodFloor': ('laminate_floor_02', False),
    'cladding': ('wood_planks', False),
    'decking': ('wood_floor_deck', True),
    'roofTiles': ('clay_roof_tiles_02', False),
    'roofTilesGrey': ('clay_roof_tiles_02', True),
    # Package "Texturen" (all surfaces): interior paint, tiles, marble, carpet, metal roof, natural stone
    'paint': ('plastered_wall_04', True),
    'tiles': ('tiled_floor_001', True),
    'marble': ('marble_01', True),
    'carpet': ('dirty_carpet', True),
    'metalRoof': ('box_profile_metal_sheet', True),
    'stoneWall': ('stone_wall', False),
}
# Grey photos that are brightened to a middle grey before they are stored (see main)
BRIGHTEN = {'paint', 'tiles', 'marble', 'carpet', 'metalRoof'}
# Tile photos whose cloudy stains are flattened and whose joints are redrawn darker (see clean_tiles)
CLEAN_TILES = {'tiles'}
SIZES = (1024, 512)
OUT = Path(__file__).resolve().parent.parent / 'public' / 'textures' / 'v1'


def srgb_to_linear(value: float) -> float:
    c = value / 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def clean_tiles(color: Image.Image, ao: Image.Image) -> Image.Image:
    """Turns a worn tile photo into clean new tiles: the large stains are removed (only the fine surface
    grain stays, at half strength) and the joints, found in the ambient occlusion map, become a darker grey.
    Otherwise white tiles would show no joints at all (the photo's joints are lighter than its tiles)."""
    grey = color.convert('L')
    pixels = np.asarray(grey).astype(float)
    stains = np.asarray(grey.filter(ImageFilter.GaussianBlur(24))).astype(float)
    tiles = 150 + (pixels - stains) * 0.45
    joint = np.clip((252 - np.asarray(ao).astype(float)) / 14, 0, 1)
    joint_image = Image.fromarray((joint * 255).astype('uint8')).filter(ImageFilter.MaxFilter(3))
    joint = np.asarray(joint_image.filter(ImageFilter.GaussianBlur(1))).astype(float) / 255
    result = tiles * (1 - joint) + 112 * joint
    return Image.fromarray(np.clip(result, 0, 255).astype('uint8'))


def main(source: Path, only: list[str]) -> None:
    stats = {}
    for family, (asset, grey) in FAMILIES.items():
        if only and family not in only:
            continue
        folder = OUT / family
        folder.mkdir(parents=True, exist_ok=True)
        color = Image.open(source / f'{asset}_diff.jpg').convert('RGB')
        ao_file = source / f'{asset}_AO.jpg'
        if family in CLEAN_TILES:
            color = clean_tiles(color, Image.open(ao_file).convert('L').resize(color.size))
        elif ao_file.exists():
            ao = Image.open(ao_file).convert('L').resize(color.size)
            # Bake half of the ambient occlusion into the color: joints and gaps get their depth
            shade = ao.point(lambda v: int(128 + v / 2))
            color = ImageChops.multiply(color, Image.merge('RGB', (shade, shade, shade)))
        if grey:
            color = color.convert('L')
            if family in BRIGHTEN and family not in CLEAN_TILES:
                # Very dark photos (carpet, metal) are brightened to a middle grey first: tinting them to a light
                # color would otherwise multiply their noise many times
                small_mean = sum(color.resize((64, 64), Image.BOX).get_flattened_data()) / 64 / 64
                factor = 150 / max(small_mean, 1)
                color = color.point(lambda v: min(255, int(v * factor)))
        normal = Image.open(source / f'{asset}_nor_gl.jpg').convert('RGB')
        rough = Image.open(source / f'{asset}_Rough.jpg').convert('L')
        for size in SIZES:
            color.resize((size, size), Image.LANCZOS).save(folder / f'color-{size}.jpg', quality=80, optimize=True)
            normal.resize((size, size), Image.LANCZOS).save(folder / f'normal-{size}.jpg', quality=85, optimize=True)
            rough.resize((size, size), Image.LANCZOS).save(folder / f'rough-{size}.jpg', quality=85, optimize=True)
        small = color.resize((64, 64), Image.BOX)
        pixels = [p if isinstance(p, tuple) else (p, p, p) for p in small.get_flattened_data()]
        mean = [sum(srgb_to_linear(p[i]) for p in pixels) / len(pixels) for i in range(3)]
        rough_mean = sum(rough.resize((64, 64), Image.BOX).get_flattened_data()) / 64 / 64 / 255
        stats[family] = {'asset': asset, 'mean': [round(v, 4) for v in mean], 'roughness': round(rough_mean, 3)}
    print(json.dumps(stats, indent=2))


if __name__ == '__main__':
    main(Path(sys.argv[1]), sys.argv[2:])
