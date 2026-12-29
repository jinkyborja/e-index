<script>
  import { GraduationCap, KeyRound, RefreshCw, ScanLine, ShieldCheck, UserRound, CalendarDays } from 'lucide-svelte';
  import {
    MAX_STUDENT_ID_LENGTH, MAX_STUDENT_TEXT_LENGTH, STUDENT_ID_PATTERN, STUDENT_STATUSES, YEAR_LEVELS
  } from '../../shared/students.js';

  export let record = null;
  export let classes = [];
  export let saving = false;
  export let onSave;
  export let onClose;

  const values = {
    id: record?.id || '',
    name: record?.name || '',
    program: record?.program || '',
    yearLevel: record?.year || '',
    status: record?.status || 'Active',
    rfid: record?.rfid || ''
  };
  let sectionIds = (record?.enrollments || []).map(item => item.sectionId);

  // A saved value outside the usual choices stays selectable.
  const withSaved = (options, value) => !value || options.includes(value) ? options : [value, ...options];
  const yearLevels = withSaved(YEAR_LEVELS, record?.year);
  const statuses = withSaved(STUDENT_STATUSES, record?.status);
  $: sections = classes.flatMap(item => (item.sectionOptions || []).map(section => ({ id: section.id, label: `${item.name} · ${section.name}` })));

  function submit(event) {
    event.preventDefault();
    if (saving) return;
    const { id, ...fields } = values;
    onSave({ ...(record ? {} : { id }), ...fields, sectionIds });
  }
</script>

<p>{record ? 'Update the student record and class enrollment.' : 'Add a student record and choose their classes.'}</p>
<small class="teacher-form-required-note">All fields are required except RFID and classes.{record ? ' The student ID cannot be changed.' : ''}</small>
<form class="teacher-form" aria-busy={saving} onsubmit={submit}>
  <fieldset class="teacher-form-fields" disabled={saving}>
    <label class="teacher-form-field">
      <span>Student ID</span>
      <span class="teacher-input-wrap"><KeyRound size={16}/><input name="studentId" bind:value={values.id} disabled={Boolean(record)} required maxlength={MAX_STUDENT_ID_LENGTH} pattern={record ? undefined : STUDENT_ID_PATTERN} title="Use letters, numbers, hyphens, periods and underscores." autocomplete="off"/></span>
    </label>
    <label class="teacher-form-field">
      <span>Full Name</span>
      <span class="teacher-input-wrap"><UserRound size={16}/><input name="studentName" bind:value={values.name} required maxlength={MAX_STUDENT_TEXT_LENGTH} autocomplete="off"/></span>
    </label>
    <label class="teacher-form-field">
      <span>Program</span>
      <span class="teacher-input-wrap"><GraduationCap size={16}/><input name="program" bind:value={values.program} required maxlength={MAX_STUDENT_TEXT_LENGTH} autocomplete="off"/></span>
    </label>
    <label class="teacher-form-field">
      <span>Year Level</span>
      <span class="teacher-input-wrap"><CalendarDays size={16}/><select name="yearLevel" bind:value={values.yearLevel} required><option value="" disabled>Select a year level</option>{#each yearLevels as year}<option value={year}>{year}</option>{/each}</select></span>
    </label>
    <label class="teacher-form-field">
      <span>Status</span>
      <span class="teacher-input-wrap"><ShieldCheck size={16}/><select name="studentStatus" bind:value={values.status} required>{#each statuses as status}<option value={status}>{status}</option>{/each}</select></span>
    </label>
    <label class="teacher-form-field">
      <span>RFID (optional)</span>
      <span class="teacher-input-wrap"><ScanLine size={16}/><input name="studentRfid" bind:value={values.rfid} maxlength={MAX_STUDENT_ID_LENGTH} autocomplete="off"/></span>
    </label>
    <div class="student-sections" role="group" aria-labelledby="student-sections-label">
      <span id="student-sections-label">Classes and sections (optional)</span>
      {#if sections.length}
        <div class="student-section-list">
          {#each sections as section (section.id)}
            <label class="student-section-option"><input type="checkbox" value={section.id} bind:group={sectionIds}/><span>{section.label}</span></label>
          {/each}
        </div>
        <small class="teacher-field-help">Removing a class keeps its saved attendance and grades.</small>
      {:else}
        <small class="teacher-field-help">There are no class sections yet.</small>
      {/if}
    </div>
  </fieldset>
  <div class="modal-actions">
    <button class="outline-btn" type="button" disabled={saving} onclick={onClose}>Cancel</button>
    <button class="primary" type="submit" disabled={saving}>{#if saving}<RefreshCw size={15}/>Saving...{:else}Save Student{/if}</button>
  </div>
</form>
