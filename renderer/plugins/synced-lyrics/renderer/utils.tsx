// NOTE(port): Romanization DROPPED in the Tauri build (user decision). The
// heavy CJK libraries (kuromoji/kuroshiro/pinyin-pro/hanja/sanscript/
// chinese-conv/es-hangul/tinyld) are removed; romanize + convertChineseCharacter
// are stubbed to identity below. Pure helpers (canonicalize, simplifyUnicode,
// selectors, tabStates) are preserved verbatim.
import { render } from 'solid-js/web';

import { waitForElement } from '../../../runtime/wait-for-element';
import { LyricsRenderer, setIsVisible } from './renderer';

export const selectors = {
  head: '#tabsContent > .tab-header:nth-of-type(2)',
  body: {
    tabRenderer: '#tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"]',
    root: 'ytmusic-description-shelf-renderer',
  },
};

// Eagerly inject the Solid container into the lyrics tab renderer so the
// component mounts regardless of whether the user has clicked the tab yet.
// isVisible controls show/hide; the container itself is always present.
export const ensureLyricsContainer = async (): Promise<void> => {
  if (document.querySelector('#synced-lyrics-container')) return;
  try {
    const tabRenderer = await waitForElement<HTMLElement>(
      selectors.body.tabRenderer,
      { maxRetry: 30, retryInterval: 200 }, // ~6s budget
    );
    const container = Object.assign(document.createElement('div'), {
      id: 'synced-lyrics-container',
    });
    tabRenderer.appendChild(container);
    render(() => <LyricsRenderer />, container);
  } catch {
    // Tab renderer not found — user may not have opened the lyrics tab yet.
    // tabStates['true'] will retry when they do.
  }
};

export const tabStates: Record<string, () => void> = {
  true: async () => {
    setIsVisible(true);
    await ensureLyricsContainer();
  },
  false: () => {
    setIsVisible(false);
  },
};

export const canonicalize = (text: string) => {
  return (
    text
      // `hi  there` => `hi there`
      .replaceAll(/\s+/g, ' ')

      // `( a )` => `(a)`
      .replaceAll(/([([]) ([^ ])/g, (_, symbol, a) => `${symbol}${a}`)
      .replaceAll(/([^ ]) ([)\]])/g, (_, a, symbol) => `${a}${symbol}`)

      // `can ' t` => `can't`
      .replaceAll(
        /([Ii]) (') ([^ ])|(n) (') (t)(?= |$)|(t) (') (s)|([^ ]) (') (re)|([^ ]) (') (ve)|([^ ]) (-) ([^ ])/g,
        (m, ...groups) => {
          for (let i = 0; i < groups.length; i += 3) {
            if (groups[i]) {
              return groups.slice(i, i + 3).join('');
            }
          }

          return m;
        },
      )
      // `Stayin ' still` => `Stayin' still`
      .replaceAll(/in ' ([^ ])/g, (_, char) => `in' ${char}`)
      .replaceAll("in ',", "in',")

      .replaceAll(", ' cause", ", 'cause")

      // `hi , there` => `hi, there`
      .replaceAll(/([^ ]) ([.,!?])/g, (_, a, symbol) => `${a}${symbol}`)

      // `hi " there "` => `hi "there"`
      .replaceAll(
        /"([^"]+)"/g,
        (_, content) =>
          `"${typeof content === 'string' ? content.trim() : content}"`,
      )
      .trim()
  );
};

export const convertChineseCharacter = (
  text: string,
  _mode: 'simplifiedToTraditional' | 'traditionalToSimplified',
): string => {
  // Stubbed: CJK conversion dropped with romanization.
  return text;
};

export const simplifyUnicode = (text?: string) =>
  text
    ? text
        .replaceAll(/ | |[ - ]| | |　/g, ' ')
        .trim()
    : text;

export const romanize = async (line: string): Promise<string> => {
  // Stubbed: romanization dropped in the Tauri build (heavy CJK libs removed).
  return line;
};
