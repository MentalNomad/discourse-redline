export class ComparisonWorker {
  constructor(url, WorkerClass = globalThis.Worker) {
    this.url = url; this.WorkerClass = WorkerClass; this.sequence = 0;
  }

  cancel() {
    this.worker?.terminate(); this.worker = null;
    this.reject?.(new Error("Comparison cancelled.")); this.reject = null;
    clearTimeout(this.timer);
  }

  compare(before, after, options = {}) {
    this.cancel();
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.reject = reject;
      this.worker = new this.WorkerClass(this.url);
      const finish = (error, result) => {
        if (id !== this.sequence) return;
        this.reject = null;
        this.worker?.terminate(); this.worker = null; clearTimeout(this.timer);
        error ? reject(error) : resolve(result);
      };
      this.worker.onmessage = ({ data }) => {
        if (data.id === id) finish(data.error ? new Error(data.error) : null, data.result);
      };
      this.worker.onerror = () => finish(new Error("The comparison worker could not run. Check the forum's worker and asset configuration."));
      this.timer = setTimeout(() => finish(new Error("Comparison timed out. Try smaller revisions.")), (options.timeoutMs || 4000) + 1500);
      this.worker.postMessage({ id, before, after, options });
    });
  }
}
