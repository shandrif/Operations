<script setup lang="ts">
import { computed, ref } from 'vue';
import { api, fmtDateTime, type Department, type User } from '@/api';
import { auth } from '@/auth';
import { useLoad } from '@/load';
import { modules } from '@/departments';
import PageHeader from '@/components/PageHeader.vue';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';

const users = useLoad(() => api<{ users: User[] }>('/users'));
const depts = useLoad(() => api<{ departments: Department[] }>('/departments'));
const secret = ref<{ name: string; email: string; password: string; emailed: boolean } | null>(null);
const error = ref<string | null>(null);

const editing = ref<User | 'new' | null>(null);
const form = ref({ name: '', email: '', role: 'manager' as 'admin' | 'manager' | 'staff', department_id: '' as string | number, sections: [] as string[] });
// Staff are Roastery only. The dashboard shows every tab's figures, so it cannot be given.
const TABS = modules.roastery.sections.filter((s) => s.key);
const tabNames = (keys: string[]) => TABS.filter((t) => keys.includes(t.key)).map((t) => t.label).join(', ');
const roasteryId = computed(() => depts.data.value?.departments.find((d) => d.slug === 'roastery')?.id);
const formError = ref<string | null>(null);
const busy = ref(false);
const free = computed(() =>
  (depts.data.value?.departments ?? []).filter((d) => d.active && (!d.manager_id || (editing.value !== 'new' && d.manager_id === editing.value?.id))),
);

function open(u: User | 'new') {
  editing.value = u;
  formError.value = null;
  form.value = u === 'new' ? { name: '', email: '', role: 'manager', department_id: '', sections: [] } : { name: u.name, email: u.email, role: u.sections ? 'staff' : u.role, department_id: u.department_id ?? '', sections: [...(u.sections ?? [])] };
}

async function save() {
  busy.value = true;
  formError.value = null;
  try {
    const u = editing.value;
    const f = form.value;
    if (f.role === 'staff' && !f.sections.length) throw new Error('Choose at least one tab.');
    if (u === 'new') {
      const r = await api<{ user: User; temporary_password: string; emailed: boolean }>('/users', {
        body: {
          name: f.name,
          email: f.email,
          role: f.role === 'admin' ? 'admin' : 'manager',
          department_id: f.role === 'staff' ? roasteryId.value : f.role === 'manager' ? Number(f.department_id) : null,
          ...(f.role === 'staff' ? { sections: f.sections } : {}),
        },
      });
      secret.value = { name: r.user.name, email: r.user.email, password: r.temporary_password, emailed: r.emailed };
    } else {
      await api(`/users/${u!.id}`, {
        method: 'PATCH',
        body: { name: f.name, email: f.email, ...(f.role === 'staff' ? { sections: f.sections } : f.role === 'manager' ? { department_id: Number(f.department_id) } : {}) },
      });
    }
    editing.value = null;
    users.reload();
    depts.reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function reset(u: User) {
  if (!confirm(`Reset the password for ${u.name}? Their current password stops working.`)) return;
  error.value = null;
  try {
    const r = await api<{ temporary_password: string; emailed: boolean }>(`/users/${u.id}/reset-password`, { method: 'POST' });
    secret.value = { name: u.name, email: u.email, password: r.temporary_password, emailed: r.emailed };
  } catch (e) {
    error.value = (e as Error).message;
  }
}

const KINDS = [
  { key: 'account', label: 'Simple test', hint: 'A short message that says email is working' },
  { key: 'weekly', label: 'Weekly roastery report', hint: 'Last week’s report, as sent on Sundays' },
  { key: 'low_stock', label: 'Low stock alert', hint: 'Groups under 7 days now, or the lowest ones if none are' },
  { key: 'orders', label: 'Order arrival reminder', hint: 'The next open green bean orders' },
] as const;
const testing = ref<User | null>(null);
const testKind = ref<(typeof KINDS)[number]['key']>('account');
const testResult = ref<{ ok: boolean; text: string } | null>(null);

async function sendTest() {
  const u = testing.value!;
  busy.value = true;
  formError.value = null;
  try {
    const r = await api<{ sent: boolean; subject: string }>(`/users/${u.id}/test-email`, { body: { kind: testKind.value } });
    testResult.value = r.sent
      ? { ok: true, text: `Sent “${r.subject}” to ${u.email}. It can take a minute to arrive.` }
      : { ok: false, text: `The test email to ${u.email} did not go out. Check that BREVO_API_KEY is set in Cloudflare.` };
    testing.value = null;
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function toggle(u: User) {
  error.value = null;
  try {
    await api(`/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } });
    users.reload();
    depts.reload();
  } catch (e) {
    error.value = (e as Error).message;
  }
}
</script>

<template>
  <PageHeader title="Users" sub="Admins, one manager per department, and Roastery staff limited to their tabs">
    <button class="btn" @click="open('new')">Add user</button>
  </PageHeader>
  <ErrorBox :error="users.error.value ?? error" />

  <div v-if="secret" class="notice flex flex-wrap items-center gap-x-3 gap-y-2">
    <span>Temporary password for <strong class="font-medium">{{ secret.name }}</strong> ({{ secret.email }})</span>
    <code class="rounded-md bg-white px-2 py-0.5 font-mono text-[15px] text-ink select-all">{{ secret.password }}</code>
    <span class="w-full text-[13px]">
      {{ secret.emailed ? `Emailed to ${secret.email} with the sign-in link.` : 'The email did not go out, so share it with them privately.' }}
      They set their own password when they sign in. It is not shown again.
    </span>
    <button class="btn btn-quiet btn-sm" @click="secret = null">Done</button>
  </div>

  <div v-if="testResult" class="flex flex-wrap items-center gap-x-3 gap-y-2" :class="testResult.ok ? 'notice' : 'error'">
    <span>{{ testResult.text }}</span>
    <button class="btn btn-quiet btn-sm" @click="testResult = null">Done</button>
  </div>

  <div class="card overflow-x-auto">
    <table class="table">
      <thead><tr><th>Name</th><th>Role</th><th>Department</th><th>Last sign-in</th><th>Status</th><th /></tr></thead>
      <tbody>
        <tr v-for="u in users.data.value?.users" :key="u.id">
          <td><p class="font-medium">{{ u.name }}</p><p class="text-[13px] text-ink-3">{{ u.email }}</p></td>
          <td>{{ u.role === 'admin' ? 'Admin' : u.sections ? 'Staff' : 'Manager' }}</td>
          <td :class="u.department_name ? '' : 'text-ink-3'">{{ u.department_name ?? 'All' }}<p v-if="u.sections" class="min-w-52 text-[13px] text-ink-3">{{ tabNames(u.sections) }}</p></td>
          <td class="text-[13px] text-ink-2 tabular-nums">{{ fmtDateTime(u.last_login_at) }}</td>
          <td>
            <span v-if="!u.active" class="badge">Inactive</span>
            <span v-else-if="u.must_change_password" class="badge badge-tan">Invited</span>
            <span v-else class="badge badge-good">Active</span>
          </td>
          <td>
            <div class="flex justify-end gap-2">
              <button class="btn btn-quiet btn-sm" @click="open(u)">Edit</button>
              <button class="btn btn-quiet btn-sm" @click="reset(u)">Reset password</button>
              <button v-if="u.active" class="btn btn-quiet btn-sm" @click="testing = u; formError = null; testResult = null">Test email</button>
              <button v-if="u.id !== auth.user?.id" class="btn btn-sm" :class="u.active ? 'btn-danger' : 'btn-quiet'" @click="toggle(u)">
                {{ u.active ? 'Deactivate' : 'Reactivate' }}
              </button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="testing" :title="`Send a test email to ${testing.name}`" @close="testing = null">
    <form @submit.prevent="sendTest">
      <ErrorBox :error="formError" />
      <p class="mb-4 text-[13px] text-ink-2">Goes only to {{ testing.email }}, even if they turned this email off. Nothing in the app changes.</p>
      <label v-for="k in KINDS" :key="k.key" class="mb-2 flex cursor-pointer items-start gap-3 rounded-[10px] border border-line px-3 py-2.5 has-[:checked]:border-ink">
        <input v-model="testKind" type="radio" name="kind" :value="k.key" class="mt-1 accent-[#1d1b17]" />
        <span><span class="block font-medium">{{ k.label }}</span><span class="block text-[13px] text-ink-3">{{ k.hint }}</span></span>
      </label>
      <div class="mt-4 flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="testing = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Sending…' : 'Send test' }}</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="editing" :title="editing === 'new' ? 'Add user' : `Edit ${editing.name}`" @close="editing = null">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="un">Full name</label><input id="un" v-model="form.name" class="input" required maxlength="100" /></div>
      <div class="field"><label class="label" for="ue">Email</label><input id="ue" v-model="form.email" class="input" type="email" required /></div>
      <div v-if="editing === 'new'" class="field">
        <label class="label" for="ur">Role</label>
        <select id="ur" v-model="form.role" class="input">
          <option value="manager">Department manager</option>
          <option value="staff">Roastery staff, only the tabs you choose</option>
          <option value="admin">Admin, sees everything</option>
        </select>
      </div>
      <div v-if="form.role === 'manager'" class="field">
        <label class="label" for="ud">Department</label>
        <select id="ud" v-model="form.department_id" class="input" required>
          <option value="">Choose…</option>
          <option v-for="d in free" :key="d.id" :value="d.id">{{ d.name }}</option>
        </select>
        <span class="hint">Only departments without a manager are listed</span>
      </div>
      <fieldset v-if="form.role === 'staff'" class="field">
        <legend class="label mb-2">Tabs they can open and edit</legend>
        <div class="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          <label v-for="t in TABS" :key="t.key" class="flex cursor-pointer items-center gap-2 text-sm">
            <input v-model="form.sections" type="checkbox" :value="t.key" class="h-4 w-4 shrink-0 accent-ink" />{{ t.label }}
          </label>
        </div>
      </fieldset>
      <p v-if="editing === 'new'" class="mb-4 text-[13px] text-ink-3">A temporary password is created for you to share with them</p>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="editing = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : editing === 'new' ? 'Create user' : 'Save' }}</button>
      </div>
    </form>
  </Modal>
</template>
