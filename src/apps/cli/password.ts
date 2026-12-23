// Sets new random panel credentials and prints them as JSON.
//
//   node dist/apps/cli/password.js [--if-missing]
//
// --if-missing keeps credentials that exist and prints {} instead. A running
// server picks up the change and signs every browser out.

import { config } from '../../core/config.js';
import { openSettings } from '../../core/settings.js';

const settings = openSettings(config.settingsFile);
const keep = process.argv.includes('--if-missing') && settings.read().admin !== null;
process.stdout.write(JSON.stringify(keep ? {} : settings.resetCredentials()) + '\n');
