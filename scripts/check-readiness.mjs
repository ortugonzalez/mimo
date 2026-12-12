import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const at = relative => existsSync(resolve(relative));
console.log(JSON.stringify({
  local_foundation: at('src/server.mjs') && at('test/foundation.test.mjs'),
  encrypted_openai_present: at('.secrets/openai.dpapi'),
  encrypted_luxor_present: at('.secrets/luxor.dpapi'),
  product_direction_documented: at('docs/PRODUCT.md'),
  action_design_documented: at('docs/EXPERIENCE.md'),
  public_app_verified: false, real_imessage_verified: false,
  real_shelled_build_verified: false, real_luxor_execution_verified: false,
  note: 'File presence does not prove live credentials or challenge compliance.'
}, null, 2));
