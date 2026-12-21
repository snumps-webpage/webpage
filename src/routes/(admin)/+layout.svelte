<script lang="ts">
  import Sheet from "$lib/components/paper/Sheet.svelte";
  import AdminSectionNav from "$lib/components/admin/AdminSectionNav.svelte";

  /** Admin frame: the paper sheet with the admin section nav above each page. */
  let { children } = $props();
</script>

<Sheet class="admin-sheet">
  <AdminSectionNav />
  {@render children()}
</Sheet>

<style>
  :global(.admin-sheet) {
    padding-top: 12px !important;
  }
</style>
