# Bangla Live Studio v2 — Windows AI ভয়েস ও কোডিং এজেন্ট

একটি সম্পূর্ণ স্বয়ংসম্পূর্ণ (autonomous) বাংলা লাইভ ভয়েস ও কোডিং Windows ডেস্কটপ এজেন্ট—যে আপনার সাথে ফোনের মতো বাংলায় কথা বলে এবং আপনার PC-তে অ্যাপ তৈরি, টেস্ট, ফিক্স ও `.zip` ডাউনলোড রেডি করে দেয়!

## মূল বৈশিষ্ট্য
- **১০টি Gemini API Key ভল্ট ও অটো-রোটেশন**: Settings → `১০টি API Key` ট্যাবে Key #1 থেকে Key #10 পর্যন্ত বসানো যাবে। একটি Key-এর কোটা শেষ বা এরর হলে সাথে সাথে পরের Key-তে অটো-সুইচ করবে।
- **সব আপগ্রেডেড Gemini মডেল + অটো-ফেইলওভার**:
  - **কোডিং ও এজেন্ট মডেল (১১টি)**: `gemini-4-carbon`, `gemini-4-neon`, `gemini-helium`, `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.1-pro-preview`, `gemini-3.6-flash`, `gemini-3-flash-preview`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`
  - **লাইভ ভয়েস কল মডেল (৬টি)**: `gemini-live-1`, `gemini-4-live`, `gemini-3.8-live`, `gemini-3.8-live-extended-thinking`, `gemini-3.1-flash-live-preview`, `gemini-2.5-flash-native-audio-preview-12-2025`
- **অটোনোমাস কোডিং টুল স্যুট**: `list_files`, `read_file`, `write_file`, `edit_file`, `delete_file`, `search_code`, `run_command`, `verify_project`, `create_project_zip`, `web_fetch`, `list_built_projects`।
- **ভুল কমানোর অটো-যাচাই লুপ**: যেকোনো অ্যাপ বানানোর পর এজেন্ট নিজেই `verify_project` চালিয়ে JSON, JS, HTML inline script, Python এবং `npm run build` টেস্ট করে—কোনো এরর পেলে নিজে ঠিক করে তারপর `.zip` বানায়।
- **PC প্রোজেক্ট ও ডাউনলোড সেন্টার**: এজেন্ট যেকোনো অ্যাপ তৈরি করলে **PC প্রোজেক্ট** ট্যাব থেকে এক ক্লিকে **যাচাই**, **লাইভ প্রিভিউ** ও **ZIP ডাউনলোড** করতে পারবেন।
- **লাইভ কলে ভয়েস দিয়ে অ্যাপ তৈরি**: কল চলাকালীন মুখে বললেই (`"আমাকে একটা ক্যালকুলেটর অ্যাপ বানিয়ে দাও"`) এজেন্ট ব্যাকগ্রাউন্ডে অ্যাপ বানিয়ে টেস্ট করে আপনাকে জানিয়ে দেবে!

## Windows-এ চালানোর নিয়ম

### পদ্ধতি ১: এক ক্লিকে চালু (`start-windows.bat`)
১. Windows PC-তে [Node.js LTS](https://nodejs.org) ইনস্টল করুন।
২. ZIP ফাইলটি Extract করুন।
৩. **`start-windows.bat`** ফাইলে ডাবল-ক্লিক করুন — এটি স্বয়ংক্রিয়ভাবে প্যাকেজ ইনস্টল করে Edge/Chrome অ্যাপ উইন্ডোতে Bangla Live Studio চালু করবে।

### পদ্ধতি ২: আসল `.exe` ইনস্টলার তৈরি (`build-windows-exe.bat`)
- Windows PC-তে **`build-windows-exe.bat`** ফাইলে ডাবল-ক্লিক করুন → `dist/` ফোল্ডারে `Bangla Live Studio-2.0.0-nsis.exe` এবং `portable.exe` তৈরি হয়ে যাবে।
- অথবা GitHub-এ পুশ করলে `.github/workflows/build-windows.yml` নিজেই ক্লাউডে `.exe` বিল্ড করে Artifacts-এ ডাউনলোডের জন্য রেখে দেবে।
