import { createPlugin, type MusicPlayer } from '../runtime/plugin';
import { t } from '../runtime/i18n';
import { debounce } from '../runtime/decorators';

export interface PreciseVolumePluginConfig {
  enabled: boolean;
  steps: number;
  arrowsShortcut: boolean;
  globalShortcuts: {
    volumeUp: string;
    volumeDown: string;
  };
  savedVolume: number | undefined;
}

const hudStyle = `
#volumeHud {
  z-index: 999;
  position: absolute;
  transition: opacity 0.6s;
  pointer-events: none;
  padding: 10px;
  text-shadow: rgba(0, 0, 0, 0.5) 0px 0px 12px;
}
ytmusic-player[player-ui-state_='MINIPLAYER'] #volumeHud {
  top: 0 !important;
}
`;

type PVPlayer = MusicPlayer & {
  getPlayerResponse: () => {
    videoDetails?: { musicVideoType?: string };
  };
};

function $<E extends Element = Element>(selector: string) {
  return document.querySelector<E>(selector);
}

// --- override.ts: ignore specific events on the volume slider ---------------
const ignored = {
  id: ['volume-slider', 'expand-volume-slider'],
  types: ['mousewheel', 'keydown', 'keyup'],
} as const;

function overrideAddEventListener() {
  // @ts-expect-error stash native impl
  Element.prototype._addEventListener = Element.prototype.addEventListener;
  Element.prototype.addEventListener = function (
    type: string,
    listener: (event: Event) => void,
    useCapture = false,
  ) {
    if (
      !(
        ignored.id.includes(this.id as never) &&
        ignored.types.includes(type as never)
      )
    ) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (this as any)._addEventListener(type, listener, useCapture);
    } else if (window.electronIs?.dev()) {
      console.log(`Ignoring event: "${this.id}.${type}()"`);
    }
  };
}

const overrideListener = () => {
  overrideAddEventListener();
  window.addEventListener(
    'load',
    () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      Element.prototype.addEventListener = (Element.prototype as any)._addEventListener;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (Element.prototype as any)._addEventListener = undefined;
    },
    { once: true },
  );
};

// --- renderer.ts ------------------------------------------------------------
let api: PVPlayer;
let options: PreciseVolumePluginConfig;

const moveVolumeHud = debounce((showVideo: boolean) => {
  const volumeHud = $<HTMLElement>('#volumeHud');
  if (!volumeHud) return;

  volumeHud.style.top = showVideo
    ? `${($('ytmusic-player')!.clientHeight - $('video')!.clientHeight) / 2}px`
    : '0';
}, 250);

export default createPlugin<PreciseVolumePluginConfig>({
  id: 'precise-volume',
  name: () => t('plugins.precise-volume.name'),
  description: () => t('plugins.precise-volume.description'),
  config: {
    enabled: false,
    steps: 1,
    arrowsShortcut: true,
    globalShortcuts: { volumeUp: '', volumeDown: '' },
    savedVolume: undefined,
  },
  stylesheets: [hudStyle],
  renderer: {
    start() {
      overrideListener();
    },
    async onPlayerApiReady(
      playerApi: MusicPlayer,
      context: { getConfig: () => Promise<PreciseVolumePluginConfig>; setConfig: (c: PreciseVolumePluginConfig) => Promise<void>; ipc: { on: (c: string, l: (...a: unknown[]) => void) => void } },
    ) {
      options = await context.getConfig();
      api = playerApi as PVPlayer;

      const writeOptions = debounce(() => {
        context.setConfig(options);
      }, 1000);

      const hideVolumeHud = debounce((volumeHud: HTMLElement) => {
        volumeHud.style.opacity = '0';
      }, 2000);

      const hideVolumeSlider = debounce((slider: HTMLElement) => {
        slider.classList.remove('on-hover');
      }, 2500);

      async function firstRun() {
        if (typeof options.savedVolume === 'number') {
          setTooltip(options.savedVolume);
          if (api.getVolume() !== options.savedVolume) {
            setVolume(options.savedVolume);
          }
        }

        setupPlaybar();
        setupLocalArrowShortcuts();

        const noVid =
          ($('#main-panel')?.computedStyleMap().get('display') as CSSKeywordValue)
            ?.value === 'none';
        injectVolumeHud(noVid);
        if (!noVid) {
          setupVideoPlayerOnwheel();
          // NOTE(port): original skipped this when video-toggle was enabled;
          // video-toggle is CUT, so we always handle HUD positioning here.
          const videoMode = () =>
            api.getPlayerResponse().videoDetails?.musicVideoType !==
            'MUSIC_VIDEO_TYPE_ATV';
          $('video')?.addEventListener('peard:src-changed', () =>
            moveVolumeHud(videoMode()),
          );
        }
      }

      function injectVolumeHud(noVid: boolean) {
        if (noVid) {
          const position = 'top: 18px; right: 60px;';
          const mainStyle = 'font-size: xx-large;';
          $('.center-content.ytmusic-nav-bar')?.insertAdjacentHTML(
            'beforeend',
            `<span id="volumeHud" style="${position + mainStyle}"></span>`,
          );
        } else {
          const position = 'top: 10px; left: 10px;';
          const mainStyle =
            'font-size: xxx-large; webkit-text-stroke: 1px black; font-weight: 600;';
          $('#song-video')?.insertAdjacentHTML(
            'afterend',
            `<span id="volumeHud" style="${position + mainStyle}"></span>`,
          );
        }
      }

      function showVolumeHud(volume: number) {
        const volumeHud = $<HTMLElement>('#volumeHud');
        if (!volumeHud) return;
        volumeHud.textContent = `${volume}%`;
        volumeHud.style.opacity = '1';
        hideVolumeHud(volumeHud);
      }

      function setupVideoPlayerOnwheel() {
        const panel = $<HTMLElement>('#main-panel');
        if (!panel) return;
        panel.addEventListener('wheel', (event) => {
          event.preventDefault();
          changeVolume(event.deltaY < 0);
        });
      }

      function saveVolume(volume: number) {
        options.savedVolume = volume;
        writeOptions();
      }

      function setupPlaybar() {
        const playerbar = $<HTMLElement>('ytmusic-player-bar');
        if (!playerbar) return;
        playerbar.addEventListener('wheel', (event) => {
          event.preventDefault();
          changeVolume(event.deltaY < 0);
        });
        playerbar.addEventListener('mouseenter', () => {
          playerbar.classList.add('on-hover');
        });
        playerbar.addEventListener('mouseleave', () => {
          playerbar.classList.remove('on-hover');
        });
        setupSliderObserver();
      }

      function setupSliderObserver() {
        const sliderObserver = new MutationObserver((mutations) => {
          for (const mutation of mutations) {
            if (mutation.target.nodeName === 'TP-YT-PAPER-SLIDER') {
              const target = mutation.target as HTMLInputElement;
              const targetValueNumeric = Number(target.value);
              if (
                mutation.oldValue !== target.value &&
                (typeof options.savedVolume !== 'number' ||
                  Math.abs(options.savedVolume - targetValueNumeric) > 4)
              ) {
                setTooltip(targetValueNumeric);
                saveVolume(targetValueNumeric);
              }
            }
          }
        });

        const slider = $('#volume-slider');
        if (!slider) return;
        sliderObserver.observe(slider, {
          attributeFilter: ['value'],
          attributeOldValue: true,
        });
      }

      function setVolume(value: number) {
        api.setVolume(value);
        saveVolume(value);
        updateVolumeSlider();
        setTooltip(value);
        showVolumeSlider();
        showVolumeHud(value);
      }

      function changeVolume(toIncrease: boolean) {
        const steps = Number(options.steps || 1);
        setVolume(
          toIncrease
            ? Math.min(api.getVolume() + steps, 100)
            : Math.max(api.getVolume() - steps, 0),
        );
      }

      function updateVolumeSlider() {
        const savedVolume = options.savedVolume ?? 0;
        for (const slider of ['#volume-slider', '#expand-volume-slider']) {
          const sliderElement = $<HTMLInputElement>(slider);
          if (sliderElement) {
            sliderElement.value = String(
              savedVolume > 0 && savedVolume < 5 ? 5 : savedVolume,
            );
          }
        }
      }

      function showVolumeSlider() {
        const slider = $<HTMLElement>('#volume-slider');
        if (!slider) return;
        slider.classList.add('on-hover');
        hideVolumeSlider(slider);
      }

      const tooltipTargets = [
        '#volume-slider',
        'tp-yt-paper-icon-button.volume',
        '#expand-volume-slider',
        '#expand-volume',
      ];

      function setTooltip(volume: number) {
        for (const target of tooltipTargets) {
          const tooltipTargetElement = $<HTMLElement>(target);
          if (tooltipTargetElement) {
            tooltipTargetElement.title = `${volume}%`;
          }
        }
      }

      function setupLocalArrowShortcuts() {
        if (options.arrowsShortcut) {
          window.addEventListener('keydown', (event) => {
            if ($<HTMLElement & { opened: boolean }>('ytmusic-search-box')?.opened) {
              return;
            }
            switch (event.code) {
              case 'ArrowUp': {
                event.preventDefault();
                changeVolume(true);
                break;
              }
              case 'ArrowDown': {
                event.preventDefault();
                changeVolume(false);
                break;
              }
            }
          });
        }
      }

      context.ipc.on('changeVolume', (toIncrease: unknown) =>
        changeVolume(toIncrease as boolean),
      );
      context.ipc.on('setVolume', (value: unknown) => setVolume(value as number));

      await firstRun();
    },
    onConfigChange(config: PreciseVolumePluginConfig) {
      options = config;
    },
  },
});
