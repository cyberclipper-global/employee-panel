// The company's colour theme, chosen by an admin in the admin panel
// (users/{companyId}.uiTheme). Employees can read it but not change it.
import { refs } from './firestore';

export const THEMES = ['green', 'blue', 'sky', 'lavender', 'teal', 'graphite', 'dark'];
export const DEFAULT_THEME = 'green';

export async function getTheme(companyId) {
  const snap = await refs.company(companyId).get();
  const t = snap.exists ? snap.get('uiTheme') : null;
  return THEMES.includes(t) ? t : DEFAULT_THEME;
}
