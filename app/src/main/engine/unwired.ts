import { AppError } from '../errors';
import type { EngineAdapter } from './adapter';

export const ENGINE_NOT_WIRED = 'ENGINE_NOT_WIRED';

/**
 * Used when this build has no deployment engine. Every operation fails loudly
 * with ENGINE_NOT_WIRED; nothing here pretends to detect, upload or deploy.
 */
export class UnwiredEngine implements EngineAdapter {
  constructor(private readonly reason: string) {}

  status() {
    return { wired: false, reason: this.reason };
  }

  private fail(what: string): never {
    throw new AppError(
      ENGINE_NOT_WIRED,
      `Can't ${what}: the deployment engine isn't included in this build.`,
      this.reason,
    );
  }

  detectSites(): never {
    return this.fail('look for WordPress Studio sites');
  }
  testConnection(): never {
    return this.fail('test the connection');
  }
  deploy(): never {
    return this.fail('publish');
  }
  listHistory(): never {
    return this.fail('load deployment history');
  }
  rollback(): never {
    return this.fail('roll back');
  }
}
