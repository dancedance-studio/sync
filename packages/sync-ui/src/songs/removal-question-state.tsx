import { createContext, useContext, useId, useState, type ReactElement, type ReactNode } from 'react';
import type { SongRemovalView } from '../sync-ui-types';

interface OpenQuestion {
  questionId: string;
  /** Counted when the question opened, so its words don't change while the player reads them; undefined for "Use library version". */
  removal: SongRemovalView | undefined;
}

type OpenQuestionState = ReturnType<typeof useOpenQuestionState>;

const OpenQuestionContext = createContext<OpenQuestionState | null>(null);

function useOpenQuestionState(): [OpenQuestion | null, (change: (current: OpenQuestion | null) => OpenQuestion | null) => void] {
  return useState<OpenQuestion | null>(null);
}

/** Inside it only one question is open at a time: opening one closes the one before. One around another counts for both. */
export function OneRemovalQuestion({ children }: { children: ReactNode }): ReactElement {
  const outerState = useContext(OpenQuestionContext);
  const ownState = useOpenQuestionState();
  return <OpenQuestionContext.Provider value={outerState ?? ownState}>{children}</OpenQuestionContext.Provider>;
}

export interface RemovalQuestionControl {
  isOpen: boolean;
  removal: SongRemovalView | undefined;
  open: (removal: SongRemovalView | undefined) => void;
  close: () => void;
}

/** One place that can ask the question. Outside OneRemovalQuestion it only knows its own. */
export function useRemovalQuestion(): RemovalQuestionControl {
  const questionId = useId();
  const ownState = useOpenQuestionState();
  const [openQuestion, setOpenQuestion] = useContext(OpenQuestionContext) ?? ownState;
  const isOpen = openQuestion?.questionId === questionId;
  return {
    isOpen,
    removal: isOpen ? openQuestion.removal : undefined,
    open: (removal) => { setOpenQuestion(() => ({ questionId, removal })); },
    close: () => { setOpenQuestion((current) => (current?.questionId === questionId ? null : current)); },
  };
}
