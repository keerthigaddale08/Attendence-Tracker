(() => {
  'use strict';

  const STORAGE_KEY = 'weekwise-attendance-v1';
  const palette = ['#8170ea', '#56a5d8', '#e89468', '#4eb18b', '#d9759b', '#c4a044'];
  const $ = (selector) => document.querySelector(selector);
  const elements = {
    weekRange: $('#week-range'), weekSubtitle: $('#week-subtitle'), todayLabel: $('#today-label'),
    attendancePercent: $('#attendance-percent'), attendanceProgress: $('#attendance-progress'),
    attendanceContext: $('#attendance-context'), targetChip: $('#target-chip'), conducted: $('#conducted-count'),
    attended: $('#attended-count'), missed: $('#missed-count'), classList: $('#class-list'),
    classEmpty: $('#classes-empty'), classFooter: $('#class-list-footer'), subjectList: $('#subject-list'),
    subjectEmpty: $('#subjects-empty'), belowTarget: $('#below-target'), belowTargetText: $('#below-target-text'),
    classModal: $('#class-modal'), subjectModal: $('#subject-modal'), classForm: $('#class-form'),
    subjectForm: $('#subject-form'), toast: $('#toast')
  };

  function dateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function dateFromKey(key) {
    const [year, month, day] = key.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  function mondayFor(date) {
    const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return monday;
  }

  function makeId() {
    return globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function readState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        subjects: Array.isArray(saved.subjects) ? saved.subjects : [],
        classes: Array.isArray(saved.classes) ? saved.classes : [],
        target: Number.isFinite(Number(saved.target)) ? Math.min(100, Math.max(1, Number(saved.target))) : 75
      };
    } catch {
      return { subjects: [], classes: [], target: 75 };
    }
  }

  const state = readState();
  let selectedWeek = mondayFor(new Date());
  let toastTimer;

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ subjects: state.subjects, classes: state.classes, target: state.target }));
    } catch {
      showToast('Could not save changes in this browser.');
    }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  }

  function weekKeys() {
    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(selectedWeek);
      day.setDate(day.getDate() + index);
      return dateKey(day);
    });
  }

  function classesForWeek() {
    const keys = new Set(weekKeys());
    return state.classes
      .filter((entry) => keys.has(entry.date) && state.subjects.some((subject) => subject.id === entry.subjectId))
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '99:99').localeCompare(b.time || '99:99'));
  }

  function totals(entries) {
    const conducted = entries.filter((entry) => entry.status === 'attended' || entry.status === 'missed').length;
    const attended = entries.filter((entry) => entry.status === 'attended').length;
    const missed = entries.filter((entry) => entry.status === 'missed').length;
    return { conducted, attended, missed, cancelled: entries.length - conducted, percent: conducted ? (attended / conducted) * 100 : 0 };
  }

  function neededClasses(summary) {
    if (summary.conducted === 0 || summary.percent >= state.target) return 0;
    if (state.target === 100) return Infinity;
    return Math.max(0, Math.ceil((state.target * summary.conducted - 100 * summary.attended) / (100 - state.target)));
  }

  function prettyTime(time) {
    if (!time) return 'Time not set';
    const [hours, minutes] = time.split(':').map(Number);
    const suffix = hours >= 12 ? 'PM' : 'AM';
    return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${suffix}`;
  }

  function formatDate(date, options) {
    return new Intl.DateTimeFormat(undefined, options).format(date);
  }

  function renderWeekHeading() {
    const start = new Date(selectedWeek);
    const end = new Date(selectedWeek);
    end.setDate(end.getDate() + 6);
    const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
    let range;
    if (sameMonth) {
      range = `${formatDate(start, { month: 'long' })} ${start.getDate()}–${end.getDate()}, ${end.getFullYear()}`;
    } else {
      range = `${formatDate(start, { month: 'short', day: 'numeric' })} – ${formatDate(end, { month: 'short', day: 'numeric', year: 'numeric' })}`;
    }
    const thisMonday = mondayFor(new Date());
    const isCurrent = dateKey(thisMonday) === dateKey(start);
    elements.weekRange.textContent = range;
    elements.weekSubtitle.textContent = isCurrent ? 'Your weekly snapshot · This week' : 'Your weekly snapshot';
  }

  function renderStats(entries) {
    const summary = totals(entries);
    const percent = summary.conducted ? Math.round(summary.percent) : 0;
    const needed = neededClasses(summary);
    elements.attendancePercent.textContent = String(percent);
    elements.attendanceProgress.style.width = `${Math.min(100, percent)}%`;
    elements.conducted.textContent = String(summary.conducted);
    elements.attended.textContent = String(summary.attended);
    elements.missed.textContent = String(summary.missed);
    elements.targetChip.textContent = `Target ${state.target}%`;
    if (!summary.conducted) {
      elements.attendanceContext.textContent = 'No conducted classes yet';
    } else if (needed === 0) {
      elements.attendanceContext.textContent = percent >= state.target ? 'You’re meeting your target' : 'Keep attending to build your average';
    } else {
      elements.attendanceContext.textContent = Number.isFinite(needed) ? `Attend ${needed} more ${needed === 1 ? 'class' : 'classes'} to reach target` : 'Attend every class to reach 100%';
    }
  }

  function renderClasses(entries) {
    elements.classList.innerHTML = entries.map((entry) => {
      const subject = state.subjects.find((item) => item.id === entry.subjectId);
      const date = dateFromKey(entry.date);
      const dayName = formatDate(date, { weekday: 'short' });
      const dayNumber = formatDate(date, { month: 'short', day: 'numeric' });
      const title = entry.title?.trim() || subject.name;
      const details = [subject.name, prettyTime(entry.time)].join(' · ');
      const statusText = entry.status === 'cancelled' ? 'Cancelled' : entry.status[0].toUpperCase() + entry.status.slice(1);
      return `<article class="class-row" data-class-id="${escapeHtml(entry.id)}">
        <div class="class-day"><strong>${escapeHtml(dayName)}</strong><span>${escapeHtml(dayNumber)}</span></div>
        <div class="class-info"><strong title="${escapeHtml(title)}">${escapeHtml(title)}</strong><small>${escapeHtml(details)}</small></div>
        <div class="class-meta"><select class="status-select status-${escapeHtml(entry.status)}" data-action="status" aria-label="Attendance status for ${escapeHtml(title)}">
          <option value="attended" ${entry.status === 'attended' ? 'selected' : ''}>Attended</option>
          <option value="missed" ${entry.status === 'missed' ? 'selected' : ''}>Missed</option>
          <option value="cancelled" ${entry.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
        </select><div class="row-actions"><button class="row-action" type="button" data-action="edit" aria-label="Edit ${escapeHtml(title)}" title="Edit">✎</button><button class="row-action" type="button" data-action="delete" aria-label="Delete ${escapeHtml(title)}" title="Delete">×</button></div></div>
      </article>`;
    }).join('');
    const hasEntries = entries.length > 0;
    elements.classList.hidden = !hasEntries;
    elements.classEmpty.hidden = hasEntries;
    elements.classFooter.hidden = !hasEntries;
    if (hasEntries) {
      const summary = totals(entries);
      const cancelledText = summary.cancelled ? ` · ${summary.cancelled} cancelled (not counted)` : '';
      elements.classFooter.textContent = `${entries.length} scheduled ${entries.length === 1 ? 'class' : 'classes'}${cancelledText}`;
    }
  }

  function renderSubjects(entries) {
    const summaries = state.subjects.map((subject, index) => {
      const subjectClasses = entries.filter((entry) => entry.subjectId === subject.id);
      const summary = totals(subjectClasses);
      const needed = neededClasses(summary);
      const pct = summary.conducted ? Math.round(summary.percent) : 0;
      const neededText = !summary.conducted ? 'No classes yet' : needed === 0 ? 'Target met' : Number.isFinite(needed) ? `<strong>${needed}</strong> more ${needed === 1 ? 'class' : 'classes'} needed` : '<strong>Every class</strong> needed';
      return `<article class="subject-row">
        <div class="subject-topline"><span class="subject-name"><i class="subject-dot" style="background:${palette[index % palette.length]}"></i>${escapeHtml(subject.name)}</span><span class="subject-percent">${pct}%</span></div>
        <div class="subject-progress"><span style="width:${Math.min(100, pct)}%;background:${palette[index % palette.length]}"></span></div>
        <div class="subject-bottomline"><span>${summary.attended} attended / ${summary.conducted} conducted${summary.missed ? ` · ${summary.missed} missed` : ''}</span><span class="subject-actions"><span class="needed-label">${neededText}</span><button class="mini-action" data-action="rename-subject" data-subject-id="${escapeHtml(subject.id)}" type="button" aria-label="Rename ${escapeHtml(subject.name)}">Rename</button><button class="mini-action" data-action="delete-subject" data-subject-id="${escapeHtml(subject.id)}" type="button" aria-label="Delete ${escapeHtml(subject.name)}">Delete</button></span></div>
      </article>`;
    }).join('');
    elements.subjectList.innerHTML = summaries;
    const hasSubjects = state.subjects.length > 0;
    elements.subjectList.hidden = !hasSubjects;
    elements.subjectEmpty.hidden = hasSubjects;
    const below = state.subjects.filter((subject) => {
      const summary = totals(entries.filter((entry) => entry.subjectId === subject.id));
      return summary.conducted > 0 && summary.percent < state.target;
    });
    elements.belowTarget.hidden = below.length === 0;
    elements.belowTargetText.textContent = below.length === 1 ? '1 subject is below your attendance requirement.' : `${below.length} subjects are below your attendance requirement.`;
  }

  function render() {
    const entries = classesForWeek();
    renderWeekHeading();
    renderStats(entries);
    renderClasses(entries);
    renderSubjects(entries);
    $('#target-input').value = String(state.target);
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elements.toast.classList.remove('show'), 2600);
  }

  function openModal(element) {
    element.hidden = false;
    document.body.style.overflow = 'hidden';
    const focusable = element.querySelector('input:not([type="hidden"]), select');
    focusable?.focus();
  }

  function closeModal(element) {
    element.hidden = true;
    if (elements.classModal.hidden && elements.subjectModal.hidden) document.body.style.overflow = '';
  }

  function openClassForm(entry = null) {
    if (!state.subjects.length) {
      showToast('Add a subject first, then you can log its classes.');
      openSubjectForm();
      return;
    }
    const select = $('#class-subject');
    select.innerHTML = state.subjects.map((subject) => `<option value="${escapeHtml(subject.id)}">${escapeHtml(subject.name)}</option>`).join('');
    $('#class-modal-title').textContent = entry ? 'Edit class' : 'Add a class';
    $('#save-class-button').textContent = entry ? 'Save changes' : 'Save class';
    $('#class-id').value = entry?.id || '';
    $('#class-subject').value = entry?.subjectId || state.subjects[0].id;
    const today = dateKey(new Date());
    $('#class-date').max = today;
    const keys = weekKeys();
    $('#class-date').value = entry?.date || (keys.includes(today) ? today : (keys.find((key) => key <= today) || today));
    $('#class-time').value = entry?.time || '';
    $('#class-title').value = entry?.title || '';
    $('#class-status').value = entry?.status || 'attended';
    openModal(elements.classModal);
  }

  function openSubjectForm(subject = null) {
    $('#subject-modal-title').textContent = subject ? 'Rename subject' : 'Add a subject';
    $('#subject-id').value = subject?.id || '';
    $('#subject-name').value = subject?.name || '';
    openModal(elements.subjectModal);
  }

  $('#add-class-button').addEventListener('click', () => openClassForm());
  $('#panel-add-class').addEventListener('click', () => openClassForm());
  $('#empty-add-class').addEventListener('click', () => openClassForm());
  $('#add-subject-button').addEventListener('click', () => openSubjectForm());
  $('#empty-add-subject').addEventListener('click', () => openSubjectForm());

  $('#prev-week').addEventListener('click', () => { selectedWeek.setDate(selectedWeek.getDate() - 7); render(); });
  $('#next-week').addEventListener('click', () => { selectedWeek.setDate(selectedWeek.getDate() + 7); render(); });
  $('#this-week').addEventListener('click', () => { selectedWeek = mondayFor(new Date()); render(); });

  $('#class-date').addEventListener('input', (event) => {
    const dateInput = event.currentTarget;
    const isFutureDate = dateInput.value > dateKey(new Date());
    dateInput.setCustomValidity(isFutureDate ? 'Future dates are not allowed. Choose today or an earlier date.' : '');
  });
  $('#class-date').addEventListener('invalid', (event) => {
    showToast(event.currentTarget.value > dateKey(new Date())
      ? 'Future dates are not allowed. Choose today or an earlier date.'
      : 'Please choose a class date.');
  });

  $('#target-input').addEventListener('change', (event) => {
    const value = Number(event.target.value);
    if (!Number.isFinite(value) || value < 1 || value > 100) {
      event.target.value = String(state.target);
      showToast('Choose a target between 1% and 100%.');
      return;
    }
    state.target = Math.round(value);
    save();
    render();
  });

  elements.classForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const classDate = $('#class-date').value;
    if (classDate > dateKey(new Date())) {
      $('#class-date').setCustomValidity('Future dates are not allowed. Choose today or an earlier date.');
      $('#class-date').reportValidity();
      showToast('Future dates are not allowed. Choose today or an earlier date.');
      return;
    }
    $('#class-date').setCustomValidity('');
    const id = $('#class-id').value;
    const entry = {
      id: id || makeId(), subjectId: $('#class-subject').value, date: classDate,
      time: $('#class-time').value, title: $('#class-title').value.trim(), status: $('#class-status').value
    };
    if (id) {
      const index = state.classes.findIndex((item) => item.id === id);
      if (index !== -1) state.classes[index] = entry;
    } else {
      state.classes.push(entry);
    }
    save();
    closeModal(elements.classModal);
    render();
    showToast(id ? 'Class updated.' : 'Successfully Entered');
  });

  elements.subjectForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const id = $('#subject-id').value;
    const name = $('#subject-name').value.trim();
    if (!name) return;
    const duplicate = state.subjects.some((subject) => subject.name.toLowerCase() === name.toLowerCase() && subject.id !== id);
    if (duplicate) {
      showToast('That subject already exists.');
      return;
    }
    if (id) {
      const subject = state.subjects.find((item) => item.id === id);
      if (subject) subject.name = name;
    } else {
      state.subjects.push({ id: makeId(), name });
    }
    save();
    closeModal(elements.subjectModal);
    render();
    showToast(id ? 'Subject renamed.' : 'Subject added.');
  });

  elements.classList.addEventListener('change', (event) => {
    if (event.target.dataset.action !== 'status') return;
    const row = event.target.closest('[data-class-id]');
    const entry = state.classes.find((item) => item.id === row?.dataset.classId);
    if (!entry) return;
    entry.status = event.target.value;
    save();
    render();
    showToast('Attendance status updated.');
  });

  elements.classList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const row = button.closest('[data-class-id]');
    const entry = state.classes.find((item) => item.id === row?.dataset.classId);
    if (!entry) return;
    if (button.dataset.action === 'edit') openClassForm(entry);
    if (button.dataset.action === 'delete' && window.confirm('Delete this class from your tracker?')) {
      state.classes = state.classes.filter((item) => item.id !== entry.id);
      save();
      render();
      showToast('Class deleted.');
    }
  });

  elements.subjectList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-subject-id][data-action]');
    if (!button) return;
    const subject = state.subjects.find((item) => item.id === button.dataset.subjectId);
    if (!subject) return;
    if (button.dataset.action === 'rename-subject') openSubjectForm(subject);
    if (button.dataset.action === 'delete-subject' && window.confirm(`Delete ${subject.name} and all of its recorded classes? This cannot be undone.`)) {
      state.subjects = state.subjects.filter((item) => item.id !== subject.id);
      state.classes = state.classes.filter((item) => item.subjectId !== subject.id);
      save();
      render();
      showToast('Subject and its classes deleted.');
    }
  });

  document.addEventListener('click', (event) => {
    const closeButton = event.target.closest('[data-close]');
    if (closeButton) closeModal(document.getElementById(closeButton.dataset.close));
    if (event.target.classList.contains('modal-backdrop')) closeModal(event.target);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeModal(elements.classModal);
      closeModal(elements.subjectModal);
    }
  });

  const today = new Date();
  elements.todayLabel.textContent = formatDate(today, { weekday: 'short', month: 'short', day: 'numeric' });
  render();
})();
