import { FREE_PLAN_TERMS } from "./billing/freeLimits";

export const TERMS_OF_SERVICE = `# Terms of Service

**Last Updated:** December 22, 2026

## 1. Acceptance of Terms

By accessing or using NoteDoctorAi(the "Service"), you agree to be bound by these Terms of Service ("Terms"). If you do not agree to these Terms, you may not access or use the Service.

## 2. Description of Service

NoteDoctorAiprovides authorization readiness analysis and documentation review tools for healthcare professionals. The Service assists with prior authorization workflows but does not replace professional medical judgment or guarantee authorization approval.

## 3. User Accounts

### 3.1 Account Creation
- You must provide accurate and complete information when creating an account
- You are responsible for maintaining the confidentiality of your account credentials
- You must be at least 18 years old to use the Service

### 3.2 Account Security
- You are responsible for all activities that occur under your account
- You must notify us immediately of any unauthorized use of your account
- We reserve the right to suspend or terminate accounts that violate these Terms

## 4. Subscription and Payment

### 4.1 Subscription Plans
${FREE_PLAN_TERMS}

- Paid plans are provided on a subscription basis
- Subscription fees are billed in advance on a recurring basis
- All fees are non-refundable except as required by law

### 4.2 Payment Terms
- You authorize us to charge your payment method for all fees
- You must provide current, complete, and accurate billing information
- Failure to pay may result in suspension or termination of your account

### 4.3 Cancellation
- You may cancel your subscription at any time
- Cancellation takes effect at the end of the current billing period
- No refunds will be provided for partial billing periods

## 5. HIPAA Compliance and Data Use

### 5.1 Protected Health Information (PHI)
- **DO NOT** enter patient-specific PHI including names, dates of birth, medical record numbers, or other identifying information
- Use only generic descriptions and de-identified information
- You are solely responsible for ensuring HIPAA compliance in your use of the Service

### 5.2 Data Processing
- We process data solely to provide the Service
- We implement appropriate security measures to protect your data
- We do not sell or share your data with third parties for marketing purposes

## 6. Acceptable Use

You agree NOT to:
- Violate any applicable laws or regulations
- Infringe on intellectual property rights
- Upload malicious code or attempt to compromise the Service
- Use the Service for any unlawful or fraudulent purpose
- Share your account credentials with others
- Attempt to reverse engineer or extract source code from the Service

## 7. Intellectual Property

### 7.1 Service Content
- The Service and its content are protected by copyright, trademark, and other laws
- We grant you a limited, non-exclusive, non-transferable license to use the Service
- You may not copy, modify, distribute, or create derivative works from the Service

### 7.2 User Content
- You retain ownership of content you submit to the Service
- You grant us a license to use your content solely to provide the Service
- You represent that you have the right to submit all content you provide

## 8. Disclaimers

### 8.1 No Medical Advice
- The Service provides information tools only
- The Service does not provide medical advice, diagnosis, or treatment
- Always verify information with payer portal guidelines before submission

### 8.2 No Guarantees
- We do not guarantee authorization approval or specific outcomes
- The Service is provided "as is" without warranties of any kind
- We do not warrant that the Service will be uninterrupted or error-free

## 9. Limitation of Liability

TO THE MAXIMUM EXTENT PERMITTED BY LAW:
- We are not liable for any indirect, incidental, or consequential damages
- Our total liability shall not exceed the fees you paid in the 12 months preceding the claim
- Some jurisdictions do not allow limitation of liability, so these limitations may not apply to you

## 10. Indemnification

You agree to indemnify and hold us harmless from any claims, damages, or expenses arising from:
- Your use of the Service
- Your violation of these Terms
- Your violation of any rights of another party

## 11. Modifications to Terms

- We may modify these Terms at any time
- We will provide notice of material changes via email or through the Service
- Continued use of the Service after changes constitutes acceptance of the modified Terms

## 12. Termination

### 12.1 By You
- You may terminate your account at any time through account settings

### 12.2 By Us
- We may suspend or terminate your account for violation of these Terms
- We may terminate the Service at any time with 30 days' notice

### 12.3 Effect of Termination
- Upon termination, your right to use the Service ceases immediately
- We may delete your data in accordance with our data retention policies

## 13. Governing Law

These Terms are governed by the laws of the United States, without regard to conflict of law provisions.

## 14. Dispute Resolution

### 14.1 Informal Resolution
- Before filing a claim, you agree to contact us to attempt informal resolution

### 14.2 Arbitration
- Any disputes shall be resolved through binding arbitration
- You waive the right to participate in class actions

## 15. General Provisions

### 15.1 Entire Agreement
- These Terms constitute the entire agreement between you and us

### 15.2 Severability
- If any provision is found unenforceable, the remaining provisions remain in effect

### 15.3 Waiver
- Failure to enforce any provision does not constitute a waiver

### 15.4 Assignment
- You may not assign these Terms without our consent
- We may assign these Terms to any successor or affiliate

## 16. Contact Information

For questions about these Terms, please contact us at:
- Email: [sales@notedoctor.ai](mailto:sales@notedoctor.ai)

---

By using the Service, you acknowledge that you have read, understood, and agree to be bound by these Terms of Service.
`;

export const PRIVACY_POLICY = `# Privacy Policy

**Last Updated:** April 11, 2026

## 1. Introduction

NoteDoctorAi("we," "our," or "us") is committed to protecting your privacy. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our Service.

## 2. Information We Collect

### 2.1 Information You Provide
- **Account Information:** Name, email address, password
- **Billing Information:** Payment method details (processed by Stripe)
- **Usage Data:** Queries, documents uploaded, and interactions with the Service
- **Profile Information:** Optional information you choose to provide

### 2.2 Automatically Collected Information
- **Log Data:** IP address, browser type, device information, access times
- **Cookies:** Session cookies, preference cookies, analytics cookies
- **Usage Analytics:** Feature usage, performance metrics, error logs

### 2.3 Information from Third Parties
- **Payment Processor:** Stripe provides payment confirmation and subscription status
- **Authentication:** Supabase handles authentication and session management

## 3. How We Use Your Information

We use your information to:
- Provide, maintain, and improve the Service
- Process payments and manage subscriptions
- Send service-related communications and updates
- Respond to your inquiries and support requests
- Monitor and analyze usage patterns and trends
- Detect, prevent, and address technical issues and security threats
- Comply with legal obligations

## 4. HIPAA and Protected Health Information

### 4.1 PHI Prohibition
- **You must NOT submit Protected Health Information (PHI)** to the Service
- The Service is designed for de-identified, generic clinical information only
- We are not a HIPAA Business Associate and do not sign Business Associate Agreements

### 4.2 Your Responsibility
- You are solely responsible for ensuring HIPAA compliance
- You must de-identify all information before submitting to the Service
- We are not liable for any PHI you submit in violation of these terms

## 5. Data Storage and Security

### 5.1 Data Storage
- Data is stored on secure servers provided by Supabase and other cloud providers
- We use industry-standard encryption for data in transit (TLS/SSL)
- Database encryption at rest is provided by our infrastructure partners

### 5.2 Security Measures
- Multi-factor authentication options
- Regular security audits and vulnerability assessments
- Access controls and authentication requirements
- Monitoring for unauthorized access

### 5.3 Data Retention
- Account data is retained while your account is active
- Usage data may be retained for analytics and service improvement
- Upon account deletion, we delete or anonymize your data within 90 days
- Some data may be retained longer as required by law

## 6. How We Share Your Information

### 6.1 Service Providers
We share information with third-party service providers who perform services on our behalf:
- **Stripe:** Payment processing
- **Supabase:** Database and authentication
- **OpenAI:** AI model processing (de-identified queries only)
- **Cloud Infrastructure:** Hosting and storage providers

### 6.2 Legal Requirements
We may disclose information if required to:
- Comply with legal obligations, court orders, or subpoenas
- Protect our rights, property, or safety
- Investigate fraud or security issues
- Enforce our Terms of Service

### 6.3 Business Transfers
In the event of a merger, acquisition, or sale of assets, your information may be transferred to the acquiring entity.

### 6.4 With Your Consent
We may share information for other purposes with your explicit consent.

## 7. Your Rights and Choices

### 7.1 Access and Correction
- You can access and update your account information through account settings
- You can request a copy of your data by contacting us

### 7.2 Data Deletion
- You can delete your account at any time through account settings
- You can request deletion of specific data by contacting us

### 7.3 Marketing Communications
- You can opt out of marketing emails via the unsubscribe link
- Service-related communications cannot be opted out of while using the Service

### 7.4 Cookies
- You can control cookies through your browser settings
- Disabling cookies may affect Service functionality

## 8. Cookies and Tracking Technologies

### 8.1 Types of Cookies
- **Essential Cookies:** Required for Service functionality
- **Analytics Cookies:** Help us understand how you use the Service
- **Preference Cookies:** Remember your settings and preferences

### 8.2 Third-Party Cookies
- Analytics providers (e.g., Google Analytics) may set cookies
- You can opt out of third-party analytics through browser settings or opt-out tools

## 9. Children's Privacy

The Service is not intended for users under 18 years of age. We do not knowingly collect information from children. If we learn we have collected information from a child, we will delete it promptly.

## 10. International Data Transfers

Your information may be transferred to and processed in countries other than your country of residence. We ensure appropriate safeguards are in place for such transfers.

## 11. California Privacy Rights

If you are a California resident, you have additional rights under the California Consumer Privacy Act (CCPA):
- Right to know what personal information is collected
- Right to know if personal information is sold or disclosed
- Right to opt out of the sale of personal information (we do not sell personal information)
- Right to request deletion of personal information
- Right to non-discrimination for exercising your rights

To exercise these rights, contact us at [sales@notedoctor.ai](mailto:sales@notedoctor.ai).

## 12. European Privacy Rights

If you are in the European Economic Area (EEA), you have rights under the General Data Protection Regulation (GDPR):
- Right of access to your personal data
- Right to rectification of inaccurate data
- Right to erasure ("right to be forgotten")
- Right to restrict processing
- Right to data portability
- Right to object to processing
- Right to withdraw consent

To exercise these rights, contact us at [sales@notedoctor.ai](mailto:sales@notedoctor.ai).

## 13. Changes to This Privacy Policy

We may update this Privacy Policy from time to time. We will notify you of material changes by:
- Posting the updated policy on the Service
- Sending an email to your registered email address
- Displaying a notice on the Service

Your continued use of the Service after changes constitutes acceptance of the updated Privacy Policy.

## 14. Data Breach Notification

In the event of a data breach that affects your personal information, we will notify you and relevant authorities as required by applicable law.

## 15. Contact Us

For questions or concerns about this Privacy Policy or our data practices, please contact us:

- **Email:** [sales@notedoctor.ai](mailto:sales@notedoctor.ai)
- **Support:** [sales@notedoctor.ai](mailto:sales@notedoctor.ai)


## 16. Consent

By using the Service, you consent to the collection, use, and sharing of your information as described in this Privacy Policy.

---

**Effective Date:** April 11, 2026

This Privacy Policy was last updated on the date indicated above. Please review it periodically for any changes.
`;

export const AI_SUBSCRIPTION_AGREEMENT = `# NoteDoctorAiSubscription Agreement

**Last Updated:** December 22, 2026

This Agreement is between you and NoteDoctorAiLLC ("AI") and describes the terms and conditions under which AI will make available certain Services, and you will be permitted to use those Services.

BY ACCEPTING THIS AGREEMENT, YOU AGREE TO THESE TERMS AND CONDITIONS. IF YOU DO NOT AGREE, YOU MAY NOT USE THE SERVICES. IN THE EVENT YOU REJECT THIS AGREEMENT WITHIN TEN (10) DAYS OF PURCHASE, YOU MAY REQUEST A FULL REFUND.

${FREE_PLAN_TERMS}

For complete terms, please contact [sales@notedoctor.ai](mailto:sales@notedoctor.ai)

This is a comprehensive subscription agreement covering service usage, payment terms, confidentiality, warranties, indemnification, and AI-specific supplemental terms including provisions for artificial intelligence features and acceptable use policies.
`;
