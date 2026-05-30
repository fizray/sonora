import { render } from 'solid-js/web';
import { createSignal, onMount } from 'solid-js';

import { createPlugin } from '../runtime/plugin';
import { t } from '../runtime/i18n';

interface ClockPluginConfig {
  enabled: boolean;
  displaySeconds: boolean;
  hour12: boolean;
}

const style = `
.clock {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  align-self: center;
}
`;

const defaultConfig: ClockPluginConfig = {
  enabled: false,
  displaySeconds: false,
  hour12: false,
};

export default createPlugin<ClockPluginConfig>({
  id: 'clock',
  name: () => t('plugins.clock.name'),
  description: () => t('plugins.clock.description'),
  config: defaultConfig,
  stylesheets: [style],
  renderer: {
    displaySeconds: defaultConfig.displaySeconds,
    hour12: defaultConfig.hour12,

    interval: null as ReturnType<typeof setInterval> | null,
    clockContainer: document.createElement('div'),
    updateTime: null as unknown as () => void,

    async start({ getConfig }) {
      const config = await getConfig();
      this.displaySeconds = config.displaySeconds;
      this.hour12 = config.hour12;

      if (!this.clockContainer) {
        this.clockContainer = document.createElement('div');
      }

      const [time, setTime] = createSignal<string>();

      const updateTime = () => {
        const timeFormat: Intl.DateTimeFormatOptions = {
          hour12: this.hour12,
          hour: 'numeric',
          minute: 'numeric',
          second: this.displaySeconds ? 'numeric' : undefined,
        };
        const now = new Date();
        setTime(now.toLocaleTimeString('en', timeFormat));
      };
      this.updateTime = updateTime;

      onMount(() => {
        this.interval = setInterval(updateTime, 1000);
      });

      render(() => <h1 class="clock"> {time()} </h1>, this.clockContainer);
      const menu = document.querySelector('.center-content');
      menu?.append(this.clockContainer);
    },
    onConfigChange(newConfig) {
      this.displaySeconds = newConfig.displaySeconds;
      this.hour12 = newConfig.hour12;
      this.updateTime?.();
    },
    stop() {
      this.clockContainer.remove();
      this.clockContainer.replaceChildren();
      if (this.interval) clearInterval(this.interval);
    },
  },
});
