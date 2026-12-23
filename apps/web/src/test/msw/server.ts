import { setupServer } from 'msw/node';
import { handlers } from './handlers';

/** MSW request-interception server used by the jsdom component-test harness (T-39). */
export const server = setupServer(...handlers);
