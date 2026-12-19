import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import matter from 'gray-matter';
import { parse as parseToml } from 'smol-toml';
import { loadDefaultJapaneseParser } from 'budoux';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const CONTENT_DIR = path.join(ROOT_DIR, 'content');
const OUTPUT_DIR = path.join(ROOT_DIR, 'static', 'assets', 'images', 'ogp', 'generated');
const LOGO_PATH = path.join(ROOT_DIR, 'static', 'assets', 'images', 'hostdon.png');
const FONTS_DIR = path.join(__dirname, 'ogp', 'fonts');

const WIDTH = 1200;
const HEIGHT = 630;
const SITE_NAME = 'Hostdon 公式ブログ';

const budouxParser = loadDefaultJapaneseParser();

function loadFonts() {
  const boldPath = path.join(FONTS_DIR, 'NotoSansJP-Bold.otf');
  const mediumPath = path.join(FONTS_DIR, 'NotoSansJP-Medium.otf');

  if (!fs.existsSync(boldPath) || !fs.existsSync(mediumPath)) {
    throw new Error(`Missing required OGP font files in ${FONTS_DIR}`);
  }

  return [
    {
      name: 'Noto Sans JP',
      data: fs.readFileSync(boldPath),
      weight: 700,
      style: 'normal',
    },
    {
      name: 'Noto Sans JP',
      data: fs.readFileSync(mediumPath),
      weight: 500,
      style: 'normal',
    },
  ];
}

function loadLogoDataUri() {
  const buffer = fs.readFileSync(LOGO_PATH);
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

function walkMarkdownFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkMarkdownFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function parseFrontmatter(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (normalized.trimStart().startsWith('+++')) {
    return matter(normalized, {
      delimiters: '+++',
      language: 'toml',
      engines: { toml: parseToml },
    });
  }
  return matter(normalized);
}

function getSlug(filePath, data) {
  if (typeof data.slug === 'string' && data.slug.trim()) {
    return data.slug.trim();
  }
  const baseName = path.basename(filePath, '.md');
  if (baseName === 'index') {
    return path.basename(path.dirname(filePath));
  }
  return baseName;
}

function measureVisualLength(text) {
  let total = 0;
  for (const ch of text) {
    // Half-width ASCII characters take roughly 0.56 of a full-width CJK glyph
    total += ch.codePointAt(0) <= 0x00ff ? 0.56 : 1.0;
  }
  return total;
}

function truncateByVisualLength(text, maxVisualLen) {
  let acc = 0;
  let result = '';
  for (const ch of text) {
    const w = ch.codePointAt(0) <= 0x00ff ? 0.56 : 1.0;
    if (acc + w > maxVisualLen - 1) {
      return `${result.trimEnd()}…`;
    }
    result += ch;
    acc += w;
  }
  return text;
}

function segmentTitle(title) {
  const trimmed = title.trim();
  const parts = trimmed.split(/(\s+)/);
  const tokens = [];
  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      if (tokens.length > 0) {
        tokens[tokens.length - 1] += ' ';
      }
    } else {
      for (const chunk of budouxParser.parse(part)) {
        tokens.push(chunk);
      }
    }
  }
  return tokens;
}

function resolveTitleLayout(rawTitle) {
  const MAX_VISUAL_LEN = 76;
  const safeTitle =
    measureVisualLength(rawTitle) > MAX_VISUAL_LEN
      ? truncateByVisualLength(rawTitle, MAX_VISUAL_LEN)
      : rawTitle.trim();

  const tokens = segmentTitle(safeTitle);
  const visualLen = measureVisualLength(safeTitle);
  const maxTokenVisualLen = tokens.reduce(
    (max, token) => Math.max(max, measureVisualLength(token.trimEnd())),
    0,
  );

  let fontSize;
  if (visualLen <= 18) {
    fontSize = 60;
  } else if (visualLen <= 28) {
    fontSize = 52;
  } else if (visualLen <= 42) {
    fontSize = 46;
  } else if (visualLen <= 56) {
    fontSize = 42;
  } else {
    fontSize = 38;
  }

  // Ensure no single unbreakable BudouX phrase overflows the 1016px content box
  const CONTENT_WIDTH = 1016;
  if (maxTokenVisualLen > 0) {
    const maxFittingSize = Math.floor(CONTENT_WIDTH / maxTokenVisualLen);
    if (maxFittingSize < fontSize) {
      fontSize = Math.max(36, maxFittingSize);
    }
  }

  return { tokens, fontSize };
}

function formatDate(rawDate) {
  if (!rawDate) return '';
  const d = rawDate instanceof Date ? rawDate : new Date(rawDate);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd}`;
}

function normalizeTags(rawTags) {
  if (!Array.isArray(rawTags)) return [];
  return rawTags
    .map((t) => String(t).trim())
    .filter(Boolean)
    .slice(0, 2);
}

function buildCardElement({ title, tags, dateText, logoDataUri }) {
  const { tokens, fontSize } = resolveTitleLayout(title);

  const rightFooterChildren =
    tags.length > 0
      ? tags.map((tag) => ({
          type: 'div',
          props: {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: '#EFF7FD',
              border: '1.5px solid #BFE0F7',
              color: '#1D6FA8',
              fontSize: 22,
              fontWeight: 500,
              lineHeight: 1,
              padding: '10px 22px',
              borderRadius: 9999,
              whiteSpace: 'nowrap',
            },
            children: tag,
          },
        }))
      : dateText
        ? [
            {
              type: 'div',
              props: {
                style: {
                  display: 'flex',
                  color: '#64748B',
                  fontSize: 24,
                  fontWeight: 500,
                },
                children: dateText,
              },
            },
          ]
        : [];

  const FRAME_PADDING = 32;
  const CARD_WIDTH = WIDTH - FRAME_PADDING * 2;
  const CARD_HEIGHT = HEIGHT - FRAME_PADDING * 2;

  return {
    type: 'div',
    props: {
      style: {
        width: WIDTH,
        height: HEIGHT,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundImage: 'linear-gradient(135deg, #2B90D9 0%, #3A7FE8 55%, #5563E2 100%)',
        fontFamily: 'Noto Sans JP',
      },
      children: [
        {
          type: 'div',
          props: {
            style: {
              width: CARD_WIDTH,
              height: CARD_HEIGHT,
              display: 'flex',
              backgroundColor: '#FFFFFF',
              borderRadius: 22,
              boxShadow: '0 14px 36px rgba(24, 39, 75, 0.22)',
            },
            children: [
              {
                type: 'div',
                props: {
                  style: {
                    display: 'flex',
                    flexGrow: 1,
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    marginTop: 48,
                    marginBottom: 38,
                    marginLeft: 56,
                    marginRight: 56,
                  },
                  children: [
                    // Title area
                    {
                      type: 'div',
                      props: {
                        style: {
                          display: 'flex',
                          flexGrow: 1,
                          flexShrink: 1,
                          alignItems: 'center',
                          width: '100%',
                          overflow: 'hidden',
                          paddingBottom: 16,
                        },
                        children: [
                          {
                            type: 'div',
                            props: {
                              style: {
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignContent: 'center',
                                width: '100%',
                                color: '#282C37',
                                fontSize,
                                fontWeight: 700,
                                lineHeight: 1.45,
                                letterSpacing: '-0.015em',
                              },
                              children: tokens.map((token) => ({
                                type: 'span',
                                props: {
                                  style: {
                                    whiteSpace: 'pre',
                                  },
                                  children: token,
                                },
                              })),
                            },
                          },
                        ],
                      },
                    },
                    // Footer row
                    {
                      type: 'div',
                      props: {
                        style: {
                          display: 'flex',
                          flexShrink: 0,
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          width: '100%',
                          paddingTop: 24,
                          borderTop: '1.5px solid #EDF2F7',
                        },
                        children: [
                          // Left: Hostdon Logo + Site Name
                          {
                            type: 'div',
                            props: {
                              style: {
                                display: 'flex',
                                alignItems: 'center',
                              },
                              children: [
                                {
                                  type: 'img',
                                  props: {
                                    src: logoDataUri,
                                    width: 158,
                                    height: 42,
                                    style: {
                                      display: 'flex',
                                      objectFit: 'contain',
                                    },
                                  },
                                },
                                {
                                  type: 'div',
                                  props: {
                                    style: {
                                      width: 2,
                                      height: 24,
                                      backgroundColor: '#CBD5E1',
                                      marginLeft: 20,
                                      marginRight: 20,
                                    },
                                  },
                                },
                                {
                                  type: 'div',
                                  props: {
                                    style: {
                                      display: 'flex',
                                      color: '#475569',
                                      fontSize: 24,
                                      fontWeight: 700,
                                      letterSpacing: '0.01em',
                                    },
                                    children: SITE_NAME,
                                  },
                                },
                              ],
                            },
                          },
                          // Right: Tag badges (or date fallback)
                          {
                            type: 'div',
                            props: {
                              style: {
                                display: 'flex',
                                alignItems: 'center',
                                gap: 12,
                              },
                              children: rightFooterChildren,
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      ],
    },
  };
}

async function generateAll() {
  const fonts = loadFonts();
  const logoDataUri = loadLogoDataUri();

  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const files = walkMarkdownFiles(CONTENT_DIR);
  let generatedCount = 0;
  let skippedCount = 0;

  for (const filePath of files) {
    const fileName = path.basename(filePath);
    if (fileName === '_index.md') {
      skippedCount++;
      continue;
    }

    const raw = fs.readFileSync(filePath, 'utf8');
    const { data } = parseFrontmatter(raw);

    if (data.draft === true) {
      console.log(`[ogp] skip (draft): ${fileName}`);
      skippedCount++;
      continue;
    }

    if (typeof data.ogimage === 'string' && data.ogimage.trim()) {
      console.log(`[ogp] skip (custom ogimage): ${fileName} -> ${data.ogimage.trim()}`);
      skippedCount++;
      continue;
    }

    const title = typeof data.title === 'string' ? data.title.trim() : '';
    if (!title) {
      console.log(`[ogp] skip (no title): ${fileName}`);
      skippedCount++;
      continue;
    }

    const slug = getSlug(filePath, data);
    const tags = normalizeTags(data.tags);
    const dateText = formatDate(data.date);

    const element = buildCardElement({ title, tags, dateText, logoDataUri });
    const svg = await satori(element, {
      width: WIDTH,
      height: HEIGHT,
      fonts,
    });

    const resvg = new Resvg(svg, {
      fitTo: {
        mode: 'width',
        value: WIDTH,
      },
    });
    const pngData = resvg.render().asPng();

    const outputPath = path.join(OUTPUT_DIR, `${slug}.png`);
    fs.writeFileSync(outputPath, pngData);
    generatedCount++;
    console.log(`[ogp] generated: ${path.relative(ROOT_DIR, outputPath)}`);
  }

  console.log(`[ogp] done: ${generatedCount} generated, ${skippedCount} skipped`);
}

generateAll().catch((err) => {
  console.error('[ogp] failed:', err);
  process.exit(1);
});
