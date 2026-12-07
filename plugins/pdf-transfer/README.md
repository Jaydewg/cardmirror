# PDF Export & Import

Export CardMirror documents to PDF with their highlighting, and import PDFs back as cards.

Everything runs inside CardMirror. No companion app is needed.

## Using it

Run these from the command palette, or bind them to ribbon buttons:

- **Export to PDF** prints the whole document and asks where to save it.
- **Export Selection to PDF** does the same for the selected text only.
- **Import PDF** asks where the content goes, then which PDF to read.

### Export

CardMirror prints the document itself, so the PDF looks the way the document looks on screen: your fonts and sizes, in the light palette. Highlights keep their colors. Shading, underlining, emphasis, bold, italic, images and paragraphs outside cards carry over too. The text in the PDF is real text that you can select.

Each page has a page number at the bottom (`3 / 12`). Pockets, hats, blocks and tags become the PDF's bookmarks.

### Import

Import first asks where the content goes:

- **New document.** The cards open in a new, unsaved document.
- **Into the open document.** The cards are added at the cursor. If that document already has content, the dialog lists *New document* first.

Then it shows the file picker.

### Settings

- **Hybrid PDF** (off by default) embeds the document inside every PDF from **Export to PDF**, so importing that PDF later is exact. Anyone who has the PDF can extract the document from it. Selection exports are never Hybrid.
- **Page size** is Letter or A4.

### Permissions

| Permission | Why |
| --- | --- |
| `doc.read` | To print your document to PDF, and to embed it in a Hybrid PDF. |
| `doc.edit` | To add the cards from a PDF to the open document. |
| `doc.create` | To open the cards from a PDF as a new document. |
| `files.pick` | To read the PDF you pick to import. |
| `files.save` | To save the PDF where you choose. |
| `print.pages` | To turn your document into a PDF. |
| `ui.dialogs` | To ask whether an imported PDF goes into this document or a new one. |
| `ui.notices` | To offer a button to finish a long import or export. |

The plugin only reads files you pick and saves only where you choose. Each picker opens only right after you run a command.

## How import reads a PDF

- **A Hybrid PDF** carries the document itself, so import uses that.
- **Any other PDF** is rebuilt from what's on the page:
  - A colored box behind text becomes a highlight. Word's 15 highlight colors are recognized, and any other color becomes shading.
  - A thin line under text becomes an underline. Underlined bold text in a card becomes emphasis.
  - Lines become paragraphs where there's extra space, where the previous line ends short, or where heading text changes to plain text.
  - Each paragraph's role comes from how its size compares with the others in the PDF, not from fixed point sizes:
    - The commonest plain size is card text.
    - The commonest bold size a little larger than that is tags.
    - Sizes clearly larger than tags become pockets, hats and blocks. Up to three of these sizes are matched to Verbatim's proportions. Beyond three, they're assigned largest to smallest.
    - A bold heading followed by a cite or card text becomes a tag. Otherwise it becomes an analytic.

  So PDFs come back the same way whether they were exported at Verbatim's sizes (26 / 22 / 16 / 13 / 11 pt) or at your own display sizes. PDFs from Verbatim through Word usually import well too. Other layouts, such as two columns or running headers, may need cleanup.

## Limits

- **Hybrid PDFs carry only cards and headings.** The embedded document is the plugin API's `doc.read` snapshot, which doesn't include paragraphs outside cards. They are printed on the page, but an exact import leaves them out.
- **Undertags move.** Within a card, they come back right after the tag.
- **Scanned PDFs (images of text) need OCR first.**
- **64 MB at most per PDF**, for both export and import.
- **Very large imports into a new document** may open only partly when CardMirror puts new documents in their own window. The message says how many paragraphs came in. Import into an open document has no such limit: the plugin adds the cards in batches.
- **Desktop app only.** Plugins don't load in the web version, and the web version can't print to PDF.
- **Needs a CardMirror with plugin API beta 3** (`files.pick`, `files.save`, `print.pages`). On older versions the commands say so.

## Hybrid PDF format

A Hybrid PDF is an ordinary PDF with one embedded file, `cardmirror-doc.json`:

```json
{
  "format": "cardmirror-hybrid-pdf",
  "version": 1,
  "title": "1AC",
  "doc": { "outline": [], "cards": [] }
}
```

`doc` is the plugin API's `doc.read` snapshot, taken with `{ formatting: true }`. Its session-only `docUid` is blanked. Readers must ignore fields they don't know. A reader that meets a higher `version` falls back to reading the page. The format only grows: fields are added, never repurposed.

## Development

```sh
npm ci --omit=dev     # pdfjs-dist and pdf-lib; other tools come from the repo's root node_modules
npm test && npm run typecheck && npm run build    # → dist/plugin.js
```

- **pdf.js** (the legacy build, for its polyfills) and **pdf-lib** are loaded only when a PDF is read or a Hybrid PDF is written, so they cost nothing at startup.
  - pdf.js parses on the main thread. Its worker module is set as `globalThis.pdfjsWorker`, so there's no Worker, no worker URL and no eval.
  - The minified bundle is about 2.2 MB, under the 5 MiB release-asset cap.
- **Import** produces `PluginInsertParagraph`s (`src/to-insert.ts`) and CardMirror builds the cards from them. The bundle carries no CardMirror code.
  - Inserts are batched under `doc.insert`'s limits (2,000 paragraphs / 100k characters per call).
- `npm run check:plugins` at the repo root installs the dependencies and runs the tests, typecheck and build.
