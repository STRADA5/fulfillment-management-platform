import assets from './icon-assets.json';

export const PWA_ICON_PATHS = {
  apple: assets.icons['180'].src,
  small: assets.icons['192'].src,
  large: assets.icons['512'].src,
};

/** Exact sizes only; callers cannot choose a file, origin, path or renderer. */
export function pwaIconPath(size: string): string | null {
  switch (size) {
    case '180': return PWA_ICON_PATHS.apple;
    case '192': return PWA_ICON_PATHS.small;
    case '512': return PWA_ICON_PATHS.large;
    default: return null;
  }
}
