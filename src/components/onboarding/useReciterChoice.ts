import { RECITATION_ENABLED } from '../../config/features';
import { useRecitation } from '../../recitation/RecitationProvider';

/**
 * The reciter the Quran tab plays, and a way to change it: the very setting the reciters sheet uses.
 * Null in a build without the Quran tab (there's no player to ask).
 */
export const useReciterChoice: () => { id: string; set: (id: string) => void } | null = RECITATION_ENABLED
  ? () => {
      const r = useRecitation();
      return { id: r.reciter.id, set: r.setReciter };
    }
  : () => null;
