// The anavaya theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in anavaya.settings.json and the generated anavaya.settings.ts;
// change them with `astryx experimental theme editor set anavaya ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {anavayaSettings} from './anavaya.settings';

export const anavayaTheme = defineTheme({
  extends: anavayaSettings,
  name: 'anavaya',
});
