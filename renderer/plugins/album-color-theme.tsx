import { FastAverageColor } from 'fast-average-color';
import Color, { type ColorInstance } from 'color';

import style from './album-color-theme.css?inline';

import { createPlugin, type MusicPlayer } from '../runtime/plugin';
import { t } from '../runtime/i18n';

const COLOR_KEY = '--ytmusic-album-color';
const DARK_COLOR_KEY = '--ytmusic-album-color-dark';
const RATIO_KEY = '--ytmusic-album-color-ratio';

interface Config {
  enabled: boolean;
  ratio: number;
  enableSeekbar: boolean;
}

type Renderer = {
  getMixedColor(
    color: string,
    key: string,
    alpha?: number,
    ratioMultiply?: number,
  ): string;
  updateColor(alpha: number): void;
  onConfigChange(newConfig: Config): void;
};

type AlbumPlayer = MusicPlayer & {
  getPlayerResponse: () => {
    videoDetails?: { thumbnail?: { thumbnails?: { url: string }[] } };
  };
};

export default createPlugin<Config>({
  id: 'album-color-theme',
  name: () => t('plugins.album-color-theme.name'),
  description: () => t('plugins.album-color-theme.description'),
  config: {
    enabled: false,
    ratio: 0.5,
    enableSeekbar: true,
  },
  stylesheets: [style],
  renderer: {
    color: null as ColorInstance | null,
    darkColor: null as ColorInstance | null,

    start() {
      // DOM refs resolved lazily in onPlayerApiReady; nothing required here.
    },
    async onPlayerApiReady(playerApiRaw: MusicPlayer, { getConfig }) {
      const playerApi = playerApiRaw as AlbumPlayer;
      const config = await getConfig();
      (this as Renderer).onConfigChange(config);

      const fastAverageColor = new FastAverageColor();

      document.addEventListener('videodatachange', async (event) => {
        if ((event as CustomEvent).detail?.name !== 'dataloaded') return;

        const playerResponse = playerApi.getPlayerResponse();
        const thumbnail =
          playerResponse?.videoDetails?.thumbnail?.thumbnails?.at(0);
        if (!thumbnail) return;

        const albumColor = await fastAverageColor
          .getColorAsync(thumbnail.url)
          .catch((err) => {
            console.error(err);
            return null;
          });

        if (albumColor) {
          const target = Color(albumColor.hex);

          this.darkColor = target.darken(0.3).rgb();
          this.color = target.darken(0.15).rgb();

          while (this.color.luminosity() > 0.5) {
            this.color = this.color?.darken(0.05);
            this.darkColor = this.darkColor?.darken(0.05);
          }

          document.documentElement.style.setProperty(
            COLOR_KEY,
            `${~~this.color.red()}, ${~~this.color.green()}, ${~~this.color.blue()}`,
          );
          document.documentElement.style.setProperty(
            DARK_COLOR_KEY,
            `${~~this.darkColor.red()}, ${~~this.darkColor.green()}, ${~~this.darkColor.blue()}`,
          );
        } else {
          document.documentElement.style.setProperty(COLOR_KEY, '0, 0, 0');
          document.documentElement.style.setProperty(DARK_COLOR_KEY, '0, 0, 0');
        }

        // NOTE(port): original checked transparent-player's opacity here; that
        // plugin is CUT, so alpha is always 1.
        (this as Renderer).updateColor(1);
      });
    },
    onConfigChange(config: Config) {
      document.documentElement.style.setProperty(
        RATIO_KEY,
        `${~~(config.ratio * 100)}%`,
      );
      if (config.enableSeekbar) document.body.classList.add('seekbar-theme');
      else document.body.classList.remove('seekbar-theme');
    },
    getMixedColor(color: string, key: string, alpha = 1, ratioMultiply?: number) {
      const keyColor = `rgba(var(${key}), ${alpha})`;

      let colorRatio = `var(${RATIO_KEY}, 50%)`;
      let originalRatio = `calc(100% - var(${RATIO_KEY}, 50%))`;
      if (ratioMultiply) {
        colorRatio = `calc(var(${RATIO_KEY}, 50%) * ${ratioMultiply})`;
        originalRatio = `calc(100% - calc(var(${RATIO_KEY}, 50%) * ${ratioMultiply}))`;
      }
      return `color-mix(in srgb, ${color} ${originalRatio}, ${keyColor} ${colorRatio})`;
    },
    updateColor(alpha: number) {
      const variableMap = {
        '--ytmusic-color-black1': '#212121',
        '--ytmusic-color-black2': '#181818',
        '--ytmusic-color-black3': '#030303',
        '--ytmusic-color-black4': '#030303',
        '--ytmusic-color-blackpure': '#000',
        '--dark-theme-background-color': '#212121',
        '--yt-spec-base-background': '#0f0f0f',
        '--yt-spec-raised-background': '#212121',
        '--yt-spec-menu-background': '#282828',
        '--yt-spec-static-brand-black': '#212121',
        '--yt-spec-static-overlay-background-solid': '#000',
        '--yt-spec-static-overlay-background-heavy': 'rgba(0,0,0,0.8)',
        '--yt-spec-static-overlay-background-medium': 'rgba(0,0,0,0.6)',
        '--yt-spec-static-overlay-background-medium-light': 'rgba(0,0,0,0.3)',
        '--yt-spec-static-overlay-background-light': 'rgba(0,0,0,0.1)',
        '--yt-spec-general-background-a': '#181818',
        '--yt-spec-general-background-b': '#0f0f0f',
        '--yt-spec-general-background-c': '#030303',
        '--yt-spec-snackbar-background': '#030303',
        '--yt-spec-filled-button-text': '#030303',
        '--yt-spec-black-1': '#282828',
        '--yt-spec-black-2': '#1f1f1f',
        '--yt-spec-black-3': '#161616',
        '--yt-spec-black-4': '#0d0d0d',
        '--yt-spec-black-pure': '#000',
        '--yt-spec-black-pure-alpha-5': 'rgba(0,0,0,0.05)',
        '--yt-spec-black-pure-alpha-10': 'rgba(0,0,0,0.1)',
        '--yt-spec-black-pure-alpha-15': 'rgba(0,0,0,0.15)',
        '--yt-spec-black-pure-alpha-30': 'rgba(0,0,0,0.3)',
        '--yt-spec-black-pure-alpha-60': 'rgba(0,0,0,0.6)',
        '--yt-spec-black-pure-alpha-80': 'rgba(0,0,0,0.8)',
        '--yt-spec-black-1-alpha-98': 'rgba(40,40,40,0.98)',
        '--yt-spec-black-1-alpha-95': 'rgba(40,40,40,0.95)',
        '--paper-toast-background-color': '#323232',
        '--ytmusic-search-background': '#030303',
        '--paper-slider-knob-color': '#f03',
        '--paper-dialog-background-color': '#212121',
        '--paper-progress-active-color-1': '#f03',
        '--paper-progress-active-color-2': '#ff2791',
        '--yt-spec-inverted-background': '#f3f3f3',
        'background': 'rgba(3, 3, 3)',
        '--ytmusic-background': 'rgba(3, 3, 3)',
      };

      const colorKeyMap: Record<string, string> = {
        'background': DARK_COLOR_KEY,
        '--ytmusic-background': DARK_COLOR_KEY,
      };

      const ratioMap: Record<string, number> = {
        '--paper-progress-active-color-1': 1.75,
        '--paper-progress-active-color-2': 1.75,
        '--yt-spec-inverted-background': 1.75,
      };

      const getMixedColor = (this as Renderer).getMixedColor.bind(this);
      Object.entries(variableMap).map(([variable, color]) => {
        const key = colorKeyMap[variable] ?? COLOR_KEY;
        const ratio = ratioMap[variable] ?? undefined;

        document.documentElement.style.setProperty(
          variable,
          getMixedColor(color, key, alpha, ratio),
          'important',
        );
      });
    },
  },
});
