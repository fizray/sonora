import { createPlugin } from '../runtime/plugin';
import { t } from '../runtime/i18n';

export default createPlugin({
  id: 'compact-sidebar',
  name: () => t('plugins.compact-sidebar.name'),
  description: () => t('plugins.compact-sidebar.description'),
  config: {
    enabled: false,
  },
  renderer: {
    getCompactSidebar: () =>
      document.querySelector<HTMLElement>('#mini-guide'),
    isCompactSidebarDisabled(this: {
      getCompactSidebar: () => HTMLElement | null;
    }) {
      const compactSidebar = this.getCompactSidebar();
      return (
        compactSidebar === null ||
        window.getComputedStyle(compactSidebar).display === 'none'
      );
    },
    start() {
      if (this.isCompactSidebarDisabled()) {
        document.querySelector<HTMLButtonElement>('#button')?.click();
      }
    },
    stop() {
      if (this.isCompactSidebarDisabled()) {
        document.querySelector<HTMLButtonElement>('#button')?.click();
      }
    },
    onConfigChange() {
      if (this.isCompactSidebarDisabled()) {
        document.querySelector<HTMLButtonElement>('#button')?.click();
      }
    },
  },
});
