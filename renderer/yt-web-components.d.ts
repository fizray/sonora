// Adapted from src/yt-web-components.d.ts. The original extended mdui/jsx.en and
// @/types/icons; for the Tauri build (no mdui pkg) we declare only the custom
// elements synced-lyrics actually uses, and type icon names as string.
import type { ComponentProps } from 'solid-js';

declare module 'solid-js' {
  namespace JSX {
    interface YtFormattedStringProps {
      text?: {
        runs: { text: string }[];
      };
      data?: object;
      disabled?: boolean;
      hidden?: boolean;
    }

    interface YtButtonRendererProps {
      data?: {
        icon?: {
          iconType: string;
        };
        isDisabled?: boolean;
        style?: string;
        text?: {
          simpleText: string;
        };
      };
    }

    interface YpYtPaperSpinnerLiteProps {
      active?: boolean;
    }

    interface TpYtPaperIconButtonProps {
      icon: string;
    }

    interface PearTransProps {
      key?: string;
    }

    interface IntrinsicElements {
      'center': ComponentProps<'div'>;
      'pear-trans': ComponentProps<'span'> & PearTransProps;
      'yt-formatted-string': ComponentProps<'span'> & YtFormattedStringProps;
      'yt-button-renderer': ComponentProps<'button'> & YtButtonRendererProps;
      'yt-touch-feedback-shape': ComponentProps<'div'>;
      'tp-yt-paper-spinner-lite': ComponentProps<'div'> &
        YpYtPaperSpinnerLiteProps;
      'tp-yt-paper-icon-button': ComponentProps<'div'> &
        TpYtPaperIconButtonProps;
      'yt-icon-button': ComponentProps<'div'> & TpYtPaperIconButtonProps;
      'tp-yt-iron-icon': ComponentProps<'div'> & TpYtPaperIconButtonProps;
      'yt-icon': ComponentProps<'div'> & TpYtPaperIconButtonProps;
      'mdui-button-icon': ComponentProps<'button'> & { icon?: string };
      // input type="range" slider component
      'tp-yt-paper-slider': ComponentProps<'input'> & {
        'value'?: number | string;
        'min'?: number | string;
        'max'?: number | string;
        'step'?: number | string;
        'disabled'?: boolean;
        'on:immediate-value-changed'?: (
          event: CustomEvent<{ value: number }>,
        ) => void;
      };
      'tp-yt-paper-progress': ComponentProps<'input'>;
    }
  }
}
