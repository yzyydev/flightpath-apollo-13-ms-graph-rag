"""Resolve fixed weights of the app's local variable font for the canvas renderer."""

from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

directory = Path("artifacts/nine/type")
directory.mkdir(exist_ok=True, parents=True)
modules = Path("node_modules")
# Preserve the source timestamp so repeated renders use identical font files.
inter = TTFont(
    modules / "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
    recalcTimestamp=False,
)
for weight in (400, 500, 600, 700):
    font = instantiateVariableFont(inter, {"wght": weight}, inplace=False)
    font.flavor = None
    font.save(directory / f"Inter{weight}.ttf")
font = TTFont(
    modules / "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2",
    recalcTimestamp=False,
)
font.flavor = None
font.save(directory / "Plex.ttf")
