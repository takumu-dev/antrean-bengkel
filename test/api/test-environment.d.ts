declare namespace Cloudflare {
  interface Env {
    /** The files of the `migrations` folder. Only the tests have this binding. */
    readonly TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
