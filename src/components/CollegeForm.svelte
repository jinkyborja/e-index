<script>
  import { Building2, KeyRound, RefreshCw } from 'lucide-svelte';
  import { MAX_COLLEGE_CODE_LENGTH, MAX_COLLEGE_NAME_LENGTH } from '../../shared/limits.js';

  export let saving = false;
  // Resolves to an error message, or an empty string once saved.
  export let onSave;
  export let onClose;

  let code = '';
  let name = '';
  let error = '';

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    error = '';
    error = await onSave({ code: code.trim().toUpperCase(), name: name.trim() });
  }
</script>

<p>New colleges start as Inactive. Confirm and activate the college before teachers can choose it.</p>
<small class="teacher-form-required-note">All fields are required.</small>
<form class="teacher-form" aria-busy={saving} onsubmit={submit}>
  <fieldset class="teacher-form-fields college-form-fields" disabled={saving}>
    <label class="teacher-form-field">
      <span>College Code</span>
      <span class="teacher-input-wrap"><KeyRound size={16}/><input class="college-code-input" name="collegeCode" bind:value={code} oninput={() => error = ''} required maxlength={MAX_COLLEGE_CODE_LENGTH} pattern=".*\S.*" title="Enter a college code." autocomplete="off" aria-describedby="college-code-help"/></span>
      <small class="teacher-field-help" id="college-code-help">Up to {MAX_COLLEGE_CODE_LENGTH} characters, saved in uppercase.</small>
    </label>
    <label class="teacher-form-field">
      <span>College Name</span>
      <span class="teacher-input-wrap"><Building2 size={16}/><input name="collegeName" bind:value={name} oninput={() => error = ''} required maxlength={MAX_COLLEGE_NAME_LENGTH} pattern=".*\S.*" title="Enter a college name." autocomplete="off"/></span>
    </label>
  </fieldset>
  {#if error}<p class="college-form-error" role="alert">{error}</p>{/if}
  <div class="modal-actions">
    <button class="outline-btn" type="button" disabled={saving} onclick={onClose}>Cancel</button>
    <button class="primary" type="submit" disabled={saving}>{#if saving}<RefreshCw size={15}/>Saving...{:else}Add College{/if}</button>
  </div>
</form>
