// A revision belongs to a single input/settings snapshot, never to a view.
export function createJob() {
  let revision = 0, controller;
  function invalidate() {
    revision++;
    controller?.abort();
    controller = null;
  }
  function begin() {
    invalidate();
    controller = new AbortController();
    return {revision,signal:controller.signal};
  }
  function assertCurrent(job) {
    if (job.revision!==revision || job.signal.aborted)
      throw new DOMException("処理を中止しました。","AbortError");
  }
  return {begin,assertCurrent,invalidate,dispose:invalidate};
}
