<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import NextAction from '#lib/v2/components/NextAction.svelte';
</script>

<NextAction label={m.automation_admins_only()} text={m.automation_admin_required()} />
