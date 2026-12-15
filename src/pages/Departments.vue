<script setup lang="ts">
import { ref } from 'vue';
import { api, type Department } from '@/api';
import { useLoad } from '@/load';
import PageHeader from '@/components/PageHeader.vue';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';

const { data, error, reload } = useLoad(() => api<{ departments: Department[] }>('/departments'));
const editing = ref<Department | 'new' | null>(null);
const form = ref({ name: '', description: '', active: true });
const formError = ref<string | null>(null);
const busy = ref(false);

function open(d: Department | 'new') {
  editing.value = d;
  form.value = d === 'new' ? { name: '', description: '', active: true } : { name: d.name, description: d.description, active: !!d.active };
  formError.value = null;
}

async function save() {
  busy.value = true;
  formError.value = null;
  try {
    const d = editing.value;
    if (d === 'new') await api('/departments', { body: { name: form.value.name, description: form.value.description } });
    else await api(`/departments/${d!.id}`, { method: 'PATCH', body: form.value });
    editing.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <PageHeader title="Departments" sub="Add a department, then give it a manager on the Users page">
    <button class="btn" @click="open('new')">Add department</button>
  </PageHeader>
  <ErrorBox :error="error" />
  <div class="card overflow-x-auto">
    <table class="table">
      <thead><tr><th>Department</th><th>Description</th><th>Manager</th><th>Status</th><th /></tr></thead>
      <tbody>
        <tr v-for="d in data?.departments" :key="d.id">
          <td class="font-medium">{{ d.name }}</td>
          <td class="text-ink-2">{{ d.description || '—' }}</td>
          <td>
            <template v-if="d.manager_name">{{ d.manager_name }}<p class="text-[13px] text-ink-3">{{ d.manager_email }}</p></template>
            <span v-else class="text-ink-3">Not assigned</span>
          </td>
          <td><span :class="d.active ? 'badge badge-good' : 'badge'">{{ d.active ? 'Active' : 'Inactive' }}</span></td>
          <td class="text-right"><button class="btn btn-quiet btn-sm" @click="open(d)">Edit</button></td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="editing" :title="editing === 'new' ? 'Add department' : `Edit ${editing.name}`" @close="editing = null">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="dn">Name</label><input id="dn" v-model="form.name" class="input" required maxlength="80" /></div>
      <div class="field"><label class="label" for="dd">Description</label><textarea id="dd" v-model="form.description" class="input" rows="3" maxlength="500" /></div>
      <label v-if="editing !== 'new'" class="mb-4 flex items-center gap-2 text-sm"><input v-model="form.active" type="checkbox" class="h-4 w-4 accent-ink" />Active</label>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="editing = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>
</template>
