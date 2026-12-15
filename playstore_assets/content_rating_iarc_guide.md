# Google Play Console: Content Rating & IARC Questionnaire Guide
**App Name:** Soulmate  
**Package Name:** `com.aayushsinghrajput.soulmate`  
**Support Email:** `soulmatelumi@gmail.com`  
**Classification:** Dating, Matchmaking & Social Discovery  
**Compliance Target:** 18+ Mature (IARC / Google Play Policies 2026)

---

## 1. App Content Declarations in Google Play Console

Before starting the IARC questionnaire, complete the prerequisite declarations in **App content** (`Policy and programs ➔ App content`):

### A. Target Audience & Content
1. **Target age groups**:
   - Check: `[x] 18 and over`
   - Uncheck all other age groups (under 13, 13-15, 16-17).
2. **Could your store listing unintentionally appeal to children?**
   - Select: **No**
   - *Reasoning*: Soulmate features adult lifestyle prompts, mature dating branding, and explicit 18+ badges that do not appeal to children.

### B. Ads Declaration
1. **Does your app contain ads?**
   - Select: **No, my app does not contain ads**
   - *Reasoning*: Soulmate is an ad-free dating experience with no third-party ad networks (and no in-app checkout in the Play Store v1.0 `.aab` build).

### C. App Access (For Google Play App Reviewers)
> **PRE-SUBMISSION ACTION REQUIRED:** Before submitting the app for review, create a real, active, 18+ verified test account in your production database and replace the placeholders below in Google Play Console (`App content ➔ App access`).

- **Access status**: **All or some functionality in my app is restricted**
- **Instructions**:
  - **Account name**: `Google Play Reviewer`
  - **Username / Email**: `[REPLACE WITH REAL PRODUCTION TEST ACCOUNT EMAIL]`
  - **Password / OTP**: `[REPLACE WITH REAL TEST ACCOUNT PASSWORD]`
  - **Notes for Reviewer**: *"Dating application requires 18+ age verification. Please test discovery swipe cards, photo verification desk, real-time chat, and audio/video calling."*

### D. News Apps / Financial Features / COVID-19
- **Is your app a news app?** ➔ **No**
- **COVID-19 contact tracing app?** ➔ **No**
- **Government app?** ➔ **No**
- **Financial services app?** ➔ **No**

---

## 2. IARC Content Rating Questionnaire (Step-by-Step)

In **Policy and programs ➔ App content ➔ Content rating**, click **Start questionnaire**.

### Step 1: Category Selection
- **Your Email Address**: `soulmatelumi@gmail.com`
- **Category**: Select **Social or Communication**  
  *(Alternative name in some Console regions: "Social Networking, Forums, and other communication apps")*

---

### Step 2: Questionnaire Answers

#### Section 1: Violence
| Question | Answer | Notes |
| :--- | :---: | :--- |
| Does the app contain violence, blood, or gore? | **No** | Soulmate contains no violent themes, weapons, or gore. |

#### Section 2: Sexuality & Nudity
| Question | Answer | Notes |
| :--- | :---: | :--- |
| Does the app contain nudity, depictions of sexual behavior, or sexual themes? | **No** *(or "Romantic/Dating themes")* | Explicit nudity, pornography, and prostitution are strictly prohibited and auto-blocked by Community Guidelines. General dating and romantic themes are present. |
| Does the app contain sexually suggestive poses or scantily clad persons? | **No** | Standard swimwear/beach photos permitted in dating profiles, but no explicit sexually provocative or adult pornography. |

#### Section 3: Language
| Question | Answer | Notes |
| :--- | :---: | :--- |
| Does the app contain potentially offensive language (profanity, curse words)? | **No** | System text has zero profanity. User-generated content is subject to reporting and automated profanity moderation. |

#### Section 4: Controlled Substances
| Question | Answer | Notes |
| :--- | :---: | :--- |
| Does the app contain references to or depictions of illegal drugs or drug use? | **No** | No drug use is promoted or facilitated. |
| Does the app reference or encourage the use of alcohol or tobacco? | **No** | Profile lifestyle prompt options mention social drinking habits (e.g. "Socially", "Never"), but the app does not sell, advertise, or promote alcoholic products. |

#### Section 5: Promotion of Restricted Products
| Question | Answer | Notes |
| :--- | :---: | :--- |
| Does the app sell or facilitate the sale of firearms, ammunition, or fireworks? | **No** | Strictly prohibited. |
| Does the app sell alcohol, tobacco, or prescription drugs? | **No** | Strictly prohibited. |

#### Section 6: Miscellaneous (Crucial for Dating Apps)
| Question | Answer | Details / Justification |
| :--- | :---: | :--- |
| **Does the app allow users to interact or exchange content with other users?** | **YES** | **Yes** — Users can chat, send voice notes, exchange photos, and make 1-on-1 audio/video calls with mutual matches. |
| **Does the app share the user's current and precise physical location with other users?** | **YES** | **Yes** — The app calculates and shows approximate distance (km) between matched users and enables optional 24/7 Safety SOS live location sharing with emergency contacts. |
| **Does the app allow users to purchase digital goods?** | **No** | **No** — The Play Store `.aab` build (`EXPO_PUBLIC_ENABLE_EXTERNAL_BILLING=false`) contains no in-app purchase or external checkout flow; it only displays membership status, daily quotas, and perks. |
| **Does the app contain unrestricted web access (e.g., a web browser)?** | **No** | Web access is restricted solely to the legal web pages (Terms of Service, Privacy Policy, Account Deletion). |

---

## 3. Expected IARC Rating Results

Upon submitting the questionnaire, IARC will generate age ratings across all international rating boards:

| Rating Authority | Expected Rating | Badge / Descriptor |
| :--- | :---: | :--- |
| **ESRB** (North America) | **Mature 17+** | *Users Interact, Location Sharing* |
| **PEGI** (Europe) | **PEGI 18** | *Online Interactions* |
| **USK** (Germany) | **USK 18** | *Users Interact* |
| **ClassInd** (Brazil) | **18+** | *Interação de Usuários* |
| **IARC Generic** (Global) | **18+** | *Users Interact, Shares Location* |

---

## 4. Final Review & Confirmation
1. Review the generated rating certificate.
2. Click **Save** and **Submit**.
3. The content rating status in Play Console will update to **Completed** with green checkmarks.
