/**
 * MSW Browser Worker Setup
 * Initializes the mock service worker for browser environments
 */

import { setupWorker } from "msw/browser";
import { handlers } from "./handlers";

export const worker = setupWorker(...handlers);
