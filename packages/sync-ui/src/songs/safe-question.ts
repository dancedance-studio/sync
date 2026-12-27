import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';

/**
 * How every question before something goes away behaves: it starts on the answer that changes nothing, so a player who
 * opened it with Enter and presses it once more loses nothing, and Escape is that answer too.
 */
export function useSafeQuestion(onSafeAnswer: () => void): { safeButtonRef: RefObject<HTMLButtonElement | null>; handleKeyDown: (event: KeyboardEvent<HTMLElement>) => void } {
  const safeButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { safeButtonRef.current?.focus(); }, []);
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onSafeAnswer();
  };
  return { safeButtonRef, handleKeyDown };
}
