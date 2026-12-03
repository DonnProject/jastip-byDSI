import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const username = process.argv[2]?.trim();

if (!supabaseUrl || !serviceRoleKey || !username) {
  throw new Error('Provide SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and an admin username.');
}
if (!process.stdin.isTTY || !process.stdin.setRawMode) {
  throw new Error('Run this command in an interactive terminal so the password can be entered without echo.');
}

function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let value = '';
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8');
    process.stdin.resume();

    const cleanup = () => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
    };
    const onData = (input: string) => {
      for (const character of input) {
        if (character === '\u0003') {
          cleanup();
          reject(new Error('Password update cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          resolve(value);
          return;
        }
        if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1);
        } else {
          value += character;
        }
      }
    };
    process.stdin.on('data', onData);
  });
}

async function updateAdminPassword() {
  const password = await readHidden('New admin password (minimum 12 characters): ');
  const confirmation = await readHidden('Confirm new admin password: ');
  if (password.length < 12 || password !== confirmation) {
    throw new Error('Password must be at least 12 characters and both entries must match.');
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false }
  });
  const { data: admin, error: lookupError } = await supabase
    .from('admins')
    .select('id')
    .eq('username', username)
    .maybeSingle();
  if (lookupError) throw new Error(`Admin lookup failed: ${lookupError.message}`);
  if (!admin) throw new Error(`Admin account "${username}" was not found.`);

  const password_hash = await bcrypt.hash(password, 10);
  const { error: updateError } = await supabase
    .from('admins')
    .update({ password_hash })
    .eq('id', admin.id);
  if (updateError) throw new Error(`Admin password update failed: ${updateError.message}`);
  console.log(`Password updated for admin "${username}". The account record was preserved.`);
}

updateAdminPassword().catch((error: unknown) => {
  console.error('[Admin password update failed]', error);
  process.exitCode = 1;
});
