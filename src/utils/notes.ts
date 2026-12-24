/** True if the saved notes have anything to show (plain text from before the editor, or its HTML) */
export const hasNotes = (value: string | null | undefined) =>
  !!value &&
  (/<(hr|li|a)\b/i.test(value) ||
    value
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .trim() !== '');
