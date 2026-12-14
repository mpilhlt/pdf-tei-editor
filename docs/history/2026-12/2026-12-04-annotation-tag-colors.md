# Annotation tag colors without greys (issue #1019)

## Problem

In visual mode, `biblScope` and `citedRange` (references variant) and `div` and `front` (segmentation variant) were shown in grey, which made them look unannotated. Their colors come from `PALETTE` in `fastapi_app/lib/utils/annotation_tags.py`: a tag's color is its name hash modulo the palette length, and two palette entries were the Catppuccin neutrals Subtext0/Subtext1 (`#a6adc8`, `#bac2de`). The near-white Rosewater (`#f5e0dc`, `seg` in the references variant) was barely distinguishable from white as an 18% tint. The reporter also asked to have `ref` back in purple; it had changed to peach when #444 shortened the palette.

## Fix

- The three entries are replaced in place (same slots, so all other tags keep their colors): lime `#c6e27a`, amber `#f0c050`, orchid `#e08ae0`.
- `PINNED_COLORS` maps tags to a fixed palette color, assigned before the hashed tags so that no other tag in the chip set takes it. `ref` is pinned to Mauve `#cba6f7`.
- A unit test checks that every palette entry is chromatic.

Resulting changes: references `biblScope` amber, `citedRange` lime, `ref` mauve (was peach), `seg` peach (was rosewater), `title` orchid (was sky; its slot was taken by `seg` before); segmentation `div` lime, `front` amber. All other tags keep their colors.
