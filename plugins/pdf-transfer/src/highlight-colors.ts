/** Word's 15 highlight colors, as CardMirror paints them (a copy of
 *  `WORD_HIGHLIGHT_COLORS` in src/editor/color-palette.ts: the plugin
 *  bundle carries no app code). These are fixed by the .docx format, so
 *  the copy can't go stale. */
export const WORD_HIGHLIGHT_COLORS: readonly { name: string; rgb: string }[] = [
  { name: 'yellow', rgb: 'FFFF00' },
  { name: 'green', rgb: '00FF00' },
  { name: 'cyan', rgb: '00FFFF' },
  { name: 'magenta', rgb: 'FF00FF' },
  { name: 'blue', rgb: '0000FF' },
  { name: 'red', rgb: 'FF0000' },
  { name: 'darkYellow', rgb: '808000' },
  { name: 'darkGreen', rgb: '008000' },
  { name: 'darkCyan', rgb: '008080' },
  { name: 'darkMagenta', rgb: '800080' },
  { name: 'darkBlue', rgb: '000080' },
  { name: 'darkRed', rgb: '800000' },
  { name: 'lightGray', rgb: 'C0C0C0' },
  { name: 'darkGray', rgb: '808080' },
  { name: 'black', rgb: '000000' },
];
