<script>
  import { Download, RefreshCw, Upload } from 'lucide-svelte';
  import { exportCsv } from '../utils/export.js';
  import { decodeCsv, IMPORT_COLUMNS, readStudentCsv } from '../utils/student-import.js';
  import { MAX_IMPORT_ROWS, YEAR_LEVELS } from '../../shared/students.js';

  export let saving = false;
  // Resolves to { message, problems } when nothing was imported.
  export let onImport;
  export let onClose;

  const MAX_FILE_BYTES = 1_000_000;
  const MAX_PROBLEMS_SHOWN = 20;
  let rows = [];
  let error = '';
  let problems = [];

  async function chooseFile(event) {
    const file = event.currentTarget.files?.[0];
    rows = [];
    error = '';
    problems = [];
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      error = 'Choose a CSV file of 1 MB or smaller.';
      return;
    }
    try {
      rows = readStudentCsv(decodeCsv(await file.arrayBuffer()));
    } catch (failure) {
      error = failure.message;
    }
  }
  async function submit(event) {
    event.preventDefault();
    if (saving || !rows.length) return;
    error = '';
    problems = [];
    const failure = await onImport(rows);
    if (failure) {
      error = failure.message;
      problems = failure.problems;
    }
  }
</script>

<p>Add up to {MAX_IMPORT_ROWS} new students from a CSV file. If any row has a problem, nothing is imported. Existing students are not changed.</p>
<form class="teacher-form" aria-busy={saving} onsubmit={submit}>
  <div class="student-import-help">
    <p><strong>Required columns:</strong> Student ID, Full Name, Program, Year Level ({YEAR_LEVELS[0]} to {YEAR_LEVELS.at(-1)}).</p>
    <p><strong>Optional columns:</strong> Status, RFID, Class, Section. Add more classes later with Edit.</p>
    <button class="text-link" type="button" onclick={() => exportCsv('student-import-template.csv', [], IMPORT_COLUMNS)}><Download size={13}/> Download a blank template</button>
  </div>
  <label class="student-import-file">
    <span>CSV file</span>
    <input type="file" accept=".csv,text/csv" disabled={saving} onchange={chooseFile}/>
  </label>
  {#if rows.length && !error}<p class="student-import-ready" role="status">{rows.length} student{rows.length === 1 ? '' : 's'} ready to import.</p>{/if}
  {#if error}
    <div class="student-import-problems" role="alert">
      <strong>{error}</strong>
      {#if problems.length}
        <ul>{#each problems.slice(0, MAX_PROBLEMS_SHOWN) as problem}<li>Student {problem.row}: {problem.message}</li>{/each}</ul>
        {#if problems.length > MAX_PROBLEMS_SHOWN}<span>And {problems.length - MAX_PROBLEMS_SHOWN} more.</span>{/if}
      {/if}
    </div>
  {/if}
  <div class="modal-actions">
    <button class="outline-btn" type="button" disabled={saving} onclick={onClose}>Cancel</button>
    <button class="primary" type="submit" disabled={saving || !rows.length}>{#if saving}<RefreshCw size={15}/>Importing...{:else}<Upload size={15}/>Import{/if}</button>
  </div>
</form>
