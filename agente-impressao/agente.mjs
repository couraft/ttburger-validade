// Agente de impressão TTBurger Validade
// Escuta a fila "print_jobs" no Supabase e envia os bytes ESC/POS para a
// Bematech MP-4200 HS pela rede (socket RAW, porta 9100).
import net from 'node:net'
import { createClient } from '@supabase/supabase-js'

const {
  PRINTER_IP, PRINTER_PORT = '9100', SUPABASE_URL, SUPABASE_ANON_KEY,
  AGENT_EMAIL, AGENT_PASSWORD, MAX_AGE_MIN = '60',
} = process.env

const log = (...a) => console.log(new Date().toLocaleString('pt-BR'), '-', ...a)

if (!PRINTER_IP) {
  console.error('Defina PRINTER_IP no arquivo .env')
  process.exit(1)
}

/** Envia bytes para a impressora e espera o envio terminar. */
function sendToPrinter(bytes) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: PRINTER_IP, port: Number(PRINTER_PORT) })
    sock.setTimeout(15000)
    sock.on('connect', () => sock.end(bytes))
    sock.on('timeout', () => { sock.destroy(); reject(new Error(`Tempo esgotado falando com ${PRINTER_IP}:${PRINTER_PORT}`)) })
    sock.on('error', (e) => reject(new Error(`Impressora ${PRINTER_IP}:${PRINTER_PORT} inacessível (${e.code || e.message})`)))
    sock.on('close', (hadError) => { if (!hadError) resolve() })
  })
}

// ---------------------------------------------------------------- teste local
if (process.argv.includes('--teste')) {
  const enc = (s) => Buffer.from(s.normalize('NFD').replace(/[̀-ͯ]/g, ''), 'ascii')
  const bytes = Buffer.concat([
    Buffer.from([0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1d, 0x21, 0x11]),
    enc('TESTE\n'),
    Buffer.from([0x1d, 0x21, 0x00]),
    enc(`Agente de impressao OK\n${PRINTER_IP}:${PRINTER_PORT}\n${new Date().toLocaleString('pt-BR')}\n\n\n\n`),
  ])
  sendToPrinter(bytes)
    .then(() => { log('Teste enviado para a impressora.'); process.exit(0) })
    .catch((e) => { log('FALHOU:', e.message); process.exit(1) })
} else {
  main()
}

async function main() {
  for (const [k, v] of Object.entries({ SUPABASE_URL, SUPABASE_ANON_KEY, AGENT_EMAIL, AGENT_PASSWORD })) {
    if (!v) { console.error(`Defina ${k} no arquivo .env`); process.exit(1) }
  }
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: true } })
  const { error } = await sb.auth.signInWithPassword({ email: AGENT_EMAIL, password: AGENT_PASSWORD })
  if (error) { console.error('Login do agente falhou:', error.message); process.exit(1) }
  log(`Agente conectado. Impressora: ${PRINTER_IP}:${PRINTER_PORT}`)

  let running = false
  let again = false
  async function processQueue() {
    if (running) { again = true; return }
    running = true
    try {
      do {
        again = false
        const { data: jobs, error } = await sb.from('print_jobs')
          .select('id, description, payload, created_at').eq('status', 'pendente')
          .order('created_at').limit(10)
        if (error) throw error
        for (const job of jobs ?? []) {
          // "reserva" o trabalho para não imprimir duas vezes se houver dois agentes
          const { data: claimed } = await sb.from('print_jobs').update({ status: 'imprimindo' })
            .eq('id', job.id).eq('status', 'pendente').select('id')
          if (!claimed?.length) continue
          const ageMin = (Date.now() - new Date(job.created_at).getTime()) / 60000
          if (ageMin > Number(MAX_AGE_MIN)) {
            await sb.from('print_jobs').update({ status: 'erro', error: 'Expirado: o agente estava desligado' }).eq('id', job.id)
            log('Ignorado (antigo):', job.description)
            continue
          }
          try {
            await sendToPrinter(Buffer.from(job.payload, 'base64'))
            await sb.from('print_jobs').update({ status: 'impresso', printed_at: new Date().toISOString(), error: null }).eq('id', job.id)
            log('Impresso:', job.description)
          } catch (e) {
            await sb.from('print_jobs').update({ status: 'erro', error: e.message }).eq('id', job.id)
            log('ERRO:', job.description, '-', e.message)
          }
        }
      } while (again)
    } catch (e) {
      log('Falha ao ler a fila:', e.message ?? e)
    } finally {
      running = false
    }
  }

  sb.channel('fila')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'print_jobs' }, () => processQueue())
    .subscribe((status) => log('Tempo real:', status))

  processQueue()
  setInterval(processQueue, 10_000) // segurança caso o tempo real caia
}
