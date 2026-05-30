import { createPlugin } from '../runtime/plugin';
import { t } from '../runtime/i18n';

import { injectRm3 } from './performance-scripts/rm3';
import { injectCpuTamer } from './performance-scripts/cpu-tamer';

export default createPlugin({
  id: 'performance-improvement',
  name: () => t('plugins.performance-improvement.name'),
  description: () => t('plugins.performance-improvement.description'),
  config: {
    enabled: true,
  },
  renderer() {
    injectRm3();
    injectCpuTamer();
  },
});
