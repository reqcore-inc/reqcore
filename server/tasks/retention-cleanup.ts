import { defineTask } from 'nitropack/runtime/task'
import { runRetentionCleanup } from '../utils/retention-cleanup'
import { pruneExpiredChatbotConversations } from '../utils/chatbotRetention'
import { pruneFeedFetchLog } from '../utils/jobFeed'
import { redactExpiredReferrals } from '../utils/referrals'
import { sendTalentBankRenewalReminders } from '../utils/talent-bank'

export default defineTask({
  meta: {
    name: 'retention-cleanup',
    description: 'Prune expired chats and referrals, and erase candidates according to retention policies',
  },
  async run() {
    const chatbotConversationsDeleted = await pruneExpiredChatbotConversations()
    const feedFetchesDeleted = await pruneFeedFetchLog()
    // Referrals whose attribution window closed without the person applying:
    // the referrer can no longer be credited, so the contact details of someone
    // who never approached the organization come out.
    const referralsRedacted = await redactExpiredReferrals()
    // Candidates on file whose consent ends within the reminder window get one
    // chance to renew before the retention sweep can pick them up.
    const talentBankReminders = await sendTalentBankRenewalReminders()
    const result = await runRetentionCleanup({ source: 'scheduled_task' })
    return { result: { ...result, chatbotConversationsDeleted, feedFetchesDeleted, referralsRedacted, talentBankReminders } }
  },
})
