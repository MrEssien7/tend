// plants.edimaessien.dev/try: the real app with made-up plants, for anyone. Built on its own (--mode try), so
// nothing in it can reach the database or anybody's account.
import { enter } from './auth.js';
import { strip } from './strip.js';

strip({ leave: () => location.assign('/') });
enter('due');
