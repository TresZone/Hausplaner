import { createContext, useContext } from 'react';
import type { EditorServices } from '../editor2d/actions';

export const AppContext = createContext<EditorServices | null>(null);

export function useServices(): EditorServices {
  const services = useContext(AppContext);
  if (!services) throw new Error('useServices must be used inside <AppContext.Provider>');
  return services;
}
