import { createContext, useContext, useState, type ReactNode } from 'react';
import type { ParlayBasketLeg } from '@/types';

interface ParlayContextValue {
  basket: ParlayBasketLeg[];
  isBuilderOpen: boolean;
  addToBasket: (leg: ParlayBasketLeg) => void;
  removeFromBasket: (index: number) => void;
  clearBasket: () => void;
  openBuilder: () => void;
  closeBuilder: () => void;
}

const ParlayContext = createContext<ParlayContextValue | null>(null);

export function ParlayProvider({ children }: { children: ReactNode }) {
  const [basket, setBasket] = useState<ParlayBasketLeg[]>([]);
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);

  function addToBasket(leg: ParlayBasketLeg) {
    setBasket((prev) => {
      // Don't add duplicate legs for the same game/event + selection
      const exists = prev.some(
        (l) => l.event_id === leg.event_id && l.selection === leg.selection && l.market === leg.market
      );
      if (exists) return prev;
      return [...prev, leg];
    });
    setIsBuilderOpen(true);
  }

  function removeFromBasket(index: number) {
    setBasket((prev) => prev.filter((_, i) => i !== index));
  }

  function clearBasket() {
    setBasket([]);
  }

  return (
    <ParlayContext.Provider
      value={{
        basket,
        isBuilderOpen,
        addToBasket,
        removeFromBasket,
        clearBasket,
        openBuilder: () => setIsBuilderOpen(true),
        closeBuilder: () => setIsBuilderOpen(false),
      }}
    >
      {children}
    </ParlayContext.Provider>
  );
}

export function useParlay() {
  const ctx = useContext(ParlayContext);
  if (!ctx) throw new Error('useParlay must be used within ParlayProvider');
  return ctx;
}
