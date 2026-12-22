/**
 * CardReflex: the Activity tally block under Settings → General, just
 * below the `activityStats` toggle: a line on what has been counted this
 * year, and a Clear button.
 */

import { showConfirm } from './confirm-dialog.js';
import { showToast } from './toast.js';
import { clearActivityStats, readActivityStats, activityStatsYears } from './activity-stats.js';

export function buildActivityStatsSection(): HTMLElement {
  const section = document.createElement('section');
  section.className = 'pmd-settings-activity-stats';
  section.dataset['anchor'] = 'activity-stats';
  const status = document.createElement('div');
  status.className = 'pmd-settings-row-desc';
  const actions = document.createElement('div');
  actions.className = 'pmd-settings-backup-actions';
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'pmd-settings-backup-btn';
  clear.textContent = 'Clear tally…';

  const refresh = (): void => {
    const year = new Date().getFullYear();
    const days = readActivityStats(year).activeDays.length;
    const any = activityStatsYears().length > 0;
    status.textContent = any
      ? `${year} so far: used on ${days} ${days === 1 ? 'day' : 'days'}.`
      : 'Nothing counted yet.';
    clear.disabled = !any;
  };
  clear.addEventListener('click', () => {
    void showConfirm({
      title: 'Clear the activity tally?',
      message: "This erases every year's counts on this device. It can't be undone.",
      confirmLabel: 'Clear tally',
      danger: true,
    }).then((ok) => {
      if (!ok) return;
      clearActivityStats();
      refresh();
      showToast('Activity tally cleared.');
    });
  });
  refresh();
  actions.append(clear);
  section.append(status, actions);
  return section;
}
