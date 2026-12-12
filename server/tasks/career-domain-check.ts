import { defineTask } from 'nitropack/runtime/task'
import { runCareerDomainChecks } from '../utils/careerDomain'

export default defineTask({
  meta: {
    name: 'career-domain-check',
    description: 'Verify pending career-site domains and re-check active ones',
  },
  async run() {
    // Pending domains become active the moment DNS and TLS are in place —
    // without the org pressing anything. Active domains are re-checked so
    // one whose DNS was removed stops receiving redirects from the app host.
    const result = await runCareerDomainChecks()
    return { result }
  },
})
