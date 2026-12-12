"""Compare two local, opaque browser screenshots. No network or rescaling."""
import json
import sys
from PIL import Image, ImageChops

reference, actual, diff_file, tolerance = sys.argv[1:]
with Image.open(reference, formats=['PNG']) as before, Image.open(actual, formats=['PNG']) as after:
    result = {'expectedSize': before.size, 'actualSize': after.size}
    width = max(before.width, after.width)
    height = max(before.height, after.height)
    if width * height > 25000000:
        raise ValueError('Screenshot exceeds 25 megapixels')
    def pad(image):
        out = Image.new('RGB', (width, height))
        out.paste(image, (0, 0))
        return out
    baseline, current = pad(before), pad(after)
    r, g, b = ImageChops.difference(baseline, current).split()
    mask = ImageChops.lighter(ImageChops.lighter(r, g), b).point(
        lambda value: 255 if value > int(tolerance) else 0)
    # Pixels outside the intersection count even when they are black.
    if before.size != after.size:
        for image in (before, after):
            valid = Image.new('L', mask.size)
            valid.paste(255, (0, 0, image.width, image.height))
            mask = ImageChops.lighter(mask, ImageChops.invert(valid))
    count = mask.histogram()[255]
    result.update(changedPixels=count, totalPixels=width * height, ratio=count / (width * height),
                  bounds=mask.getbbox(), sizeMismatch=before.size != after.size)
    if count:
        highlight = current.convert('L').convert('RGB')
        highlight.paste((255, 0, 96), mask=mask)
        highlight.save(diff_file)
    print(json.dumps(result))
