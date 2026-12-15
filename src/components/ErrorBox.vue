<script setup lang="ts">
defineProps<{ error: string | null | undefined }>();
</script>
<template>
  <div v-if="error" class="error" role="alert">{{ error }}</div>
</template>
