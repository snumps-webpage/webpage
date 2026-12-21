<script lang="ts">
  import { v7 as uuidv7 } from "uuid";
  import { uploadAdminFile } from "$lib/client/api";
  import {
    uploadAccept,
    uploadFileProblem,
    type UploadPurpose,
  } from "$lib/domain/uploads";

  let {
    recordId,
    action,
    inputName,
    label,
    imagePurpose,
    documentPurpose = null,
    issue = null,
    buttonLabel,
  }: {
    recordId: string;
    action: string;
    inputName: string;
    label: string;
    imagePurpose: Extract<
      UploadPurpose,
      "seminar-photo" | "study-photo" | "gallery-photo"
    >;
    documentPurpose?: Extract<UploadPurpose, "seminar-material"> | null;
    issue?: string | null;
    buttonLabel: string;
  } = $props();

  // What the file picker offers is what the purposes accept (audit LB32-2).
  const accept = $derived(
    documentPurpose
      ? uploadAccept(documentPurpose, imagePurpose)
      : uploadAccept(imagePurpose),
  );

  let input = $state<HTMLInputElement | null>(null);
  let uploading = $state(false);
  let clientError = $state<string | null>(null);
  let readyToRegister = false;

  const setHidden = (form: HTMLFormElement, name: string, value: string) => {
    let field = form.querySelector<HTMLInputElement>(
      `input[type="hidden"][name="${name}"]`,
    );
    if (!field) {
      field = document.createElement("input");
      field.type = "hidden";
      field.name = name;
      form.append(field);
    }
    field.value = value;
  };

  async function submit(event: SubmitEvent) {
    if (readyToRegister) {
      readyToRegister = false;
      return;
    }
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const file = input?.files?.[0];
    if (!file) {
      clientError = "업로드할 파일을 선택해 주세요.";
      return;
    }
    const purpose =
      file.type === "application/pdf" ? documentPurpose : imagePurpose;
    if (!purpose) {
      clientError = "이 화면에서는 이미지 파일만 등록할 수 있습니다.";
      return;
    }
    const problem = uploadFileProblem(purpose, {
      type: file.type,
      size: file.size,
    });
    if (problem) {
      clientError = problem;
      return;
    }
    uploading = true;
    clientError = null;
    try {
      const uploaded = await uploadAdminFile(file, purpose, uuidv7());
      // Register the staged object with the editor action (?/addFile,
      // ?/addPhoto): it promotes `pendingKey` by purpose-derived field.
      setHidden(form, "pendingKey", uploaded.s3Key);
      setHidden(
        form,
        "field",
        purpose === "seminar-material" ? "materials" : "photos",
      );
      if (input) input.value = "";
      readyToRegister = true;
      form.requestSubmit();
    } catch (error) {
      readyToRegister = false;
      clientError =
        error instanceof Error
          ? error.message
          : "파일을 업로드하지 못했습니다.";
    } finally {
      uploading = false;
    }
  }
</script>

<form
  method="POST"
  {action}
  enctype="multipart/form-data"
  class="upload-form"
  onsubmit={submit}
>
  <input type="hidden" name="id" value={recordId} />
  <label class="p-control">
    <span class="p-label">{label}</span>
    <input
      bind:this={input}
      type="file"
      class="file-input"
      name={inputName}
      {accept}
      aria-invalid={!!issue || !!clientError}
    />
    {#if clientError}<small class="p-error" role="alert">{clientError}</small
      >{:else if issue}<small class="p-error">{issue}</small>{/if}
  </label>
  <button class="p-btn p-btn--sm" type="submit" disabled={uploading}
    >{uploading ? "업로드 중…" : buttonLabel}</button
  >
</form>

<style>
  .upload-form {
    display: flex;
    align-items: end;
    justify-content: space-between;
    gap: 12px;
  }
  label {
    flex: 1;
  }
  .file-input {
    display: block;
    width: 100%;
    min-height: 36px;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--ink-2);
  }
  small {
    display: block;
  }
  @media (max-width: 520px) {
    .upload-form {
      align-items: stretch;
      flex-direction: column;
    }
    .upload-form button {
      width: 100%;
    }
  }
</style>
