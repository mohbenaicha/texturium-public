import type { EditRefusal } from './view/sessionState';

export interface EntryFacts {
  modelShown: boolean; // a model is shown and has finished loading
  canWrite: boolean; // this tab holds the project
  busy: boolean; // a projection set is open, or Generate, Generate UV or a bake is running
  refusal: EditRefusal | null; // checkEditable of the shown model
  lostExtension: string | null; // a glTF extension the exporter cannot keep
}

/** R1: why the Edit mesh button is off (the text is its tooltip), or null when the mode can open. */
export function describeEntryBlock(facts: EntryFacts): string | null {
  if (!facts.modelShown) return 'The model is not shown yet.';
  if (!facts.canWrite) return 'This project is open in another tab.';
  if (facts.busy) return 'Wait for the current task to finish.';
  if (facts.refusal === 'skinned' || facts.refusal === 'morph') return 'This model has a skeleton or morph targets and cannot be edited.';
  if (facts.refusal === 'too-large') return 'This model is too large to edit.';
  if (facts.refusal === 'no-mesh') return 'This model has no mesh to edit.';
  if (facts.lostExtension !== null) return `This model uses ${facts.lostExtension}, which cannot be saved after editing.`;
  return null;
}
