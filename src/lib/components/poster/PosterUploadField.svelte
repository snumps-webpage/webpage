<script lang="ts">
  /**
   * 세미나 포스터 직접 업로드 필드 — 신청 폼과 관리자 기록 편집기가 공유한다.
   * 파일을 스테이징에 올리고, 폼과 함께 전송될 posterPendingKey 히든 인풋을
   * 채운다. 실제 승격·검증(크기/타입/매직바이트)은 서버가 담당한다.
   */
  import { uploadAdminFile } from "$lib/client/api";
  import {
    uploadAccept,
    uploadFileProblem,
    uploadLimitMb,
  } from "$lib/domain/uploads";

  // Types and cap come from the purpose table the server checks (audit LB32-2).
  const PURPOSE = "seminar-poster";
  const maxMb = uploadLimitMb(PURPOSE);

  let {
    label = `포스터 파일 (PNG · JPEG, 최대 ${maxMb}MB)`,
    uploading = $bindable(false),
  } = $props();

  let uploadError = $state("");
  let uploadedName = $state("");
  let posterPendingKey = $state("");

  async function handleFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    posterPendingKey = "";
    uploadedName = "";
    uploadError = "";
    // An empty file is left to the server, as before.
    const problem = uploadFileProblem(PURPOSE, file);
    if (problem === "type") {
      uploadError = "PNG 또는 JPEG 파일만 올릴 수 있습니다.";
      input.value = "";
      return;
    }
    if (problem === "size") {
      uploadError = `포스터 파일은 ${maxMb}MB 이하여야 합니다.`;
      input.value = "";
      return;
    }
    uploading = true;
    try {
      const result = await uploadAdminFile(file, PURPOSE, crypto.randomUUID());
      posterPendingKey = result.s3Key;
      uploadedName = file.name;
    } catch {
      uploadError = "포스터 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.";
      posterPendingKey = "";
      uploadedName = "";
    } finally {
      uploading = false;
    }
  }
</script>

<div class="poster-upload">
  <input type="hidden" name="posterPendingKey" value={posterPendingKey} />
  <label for="poster-file" class="p-label">{label}</label>
  <input
    class="p-input file-input"
    id="poster-file"
    type="file"
    accept={uploadAccept(PURPOSE)}
    onchange={handleFile}
    disabled={uploading}
  />
  {#if uploading}<p class="p-hint" role="status">업로드 중…</p>{/if}
  {#if uploadedName}<p class="p-hint">✓ 업로드됨: {uploadedName}</p>{/if}
  {#if uploadError}<p class="p-error upload-error" role="alert">
      {uploadError}
    </p>{/if}
</div>

<style>
  .poster-upload {
    display: grid;
  }
  .poster-upload .p-label {
    margin-bottom: 6px;
  }
  .file-input {
    padding-block: 9px;
    font-size: var(--text-sm);
  }
  .poster-upload p {
    margin-top: 6px;
  }
</style>
