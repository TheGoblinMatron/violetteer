import { photoLimits } from '../../shared/limits.ts';

export class ImageQueueFull extends Error {}

// One slot per image, including both derivatives. Transfer the slot directly
// to the next waiter so an incoming job cannot jump ahead of a queued one.
export function createImageQueue({ active, waiting }: { active: number; waiting: number }) {
  let running = 0;
  const queue: (() => void)[] = [];
  return async function processImage<T>(work: () => Promise<T>): Promise<T> {
    if (running < active) running++;
    else {
      if (queue.length >= waiting) throw new ImageQueueFull();
      await new Promise<void>((resolve) => queue.push(resolve));
    }
    try {
      return await work();
    } finally {
      const next = queue.shift();
      if (next) next();
      else running--;
    }
  };
}

export const processImage = createImageQueue(photoLimits.processing);
