# แผนลงทุนรายเดือน (My Investment Planner)

เว็บแอปวางแผนและบันทึกการลงทุนรายเดือนแบบเรียบง่าย ยึดโครงสร้างจากไฟล์ Google Sheets `My_Investment_Planner` รองรับทั้ง **มือถือและคอมพิวเตอร์** และสลับได้ทั้ง **Dark Mode / Light Mode**

## จุดเด่น
- **หน้าจอสะอาด ไม่รกตา**: รายการที่ยังไม่ได้ลงทุนจะอยู่ใน Dropdown ยังไม่แสดงไอคอนให้รกหน้าจอ
- **เลือกจาก Dropdown แล้วติ๊ก "ลงทุนแล้ว"**: รายการจะโชว์เข้ามาในพอร์ตเดือนนั้นพร้อมไอคอนหมวดหมู่และอัปเดตยอดรวมทันที
- **Dark Mode & Light Mode**: สลับโหมดได้ทันทีและจดจำค่าไว้ในเครื่อง
- **2 รูปแบบการใช้งาน**:
  1. **เว็บแอปติดตั้งได้ (PWA)**: เปิดผ่าน GitHub Pages แล้วกด *เพิ่มไปยังหน้าจอโฮม / ติดตั้งแอป* บน iOS, Android, Windows, macOS
  2. **ไฟล์ Standalone HTML แยกต่างหาก**: ดาวน์โหลด `investment-planner-standalone.html` ไฟล์เดียวจบ เปิดใช้งานในเบราว์เซอร์ได้ทันทีโดยไม่ต้องติดตั้งแอป
- **รองรับการซิงก์ Google Sheets**: ใช้ไฟล์ `Code.gs` วางใน Apps Script ของไฟล์ `My_Investment_Planner` เพื่อซิงก์ข้อมูลระหว่างมือถือ คอม และชีต

## วิธีเชื่อมต่อ Google Sheets (ตัวเลือกเสริม)
1. เปิดไฟล์ `My_Investment_Planner` ใน Google Sheets
2. ไปที่ **Extensions → Apps Script** แล้ววางโค้ดจากไฟล์ `Code.gs`
3. กด **Deploy → New deployment → Web app** (Execute as: `Me`, Who has access: `Anyone`)
4. นำ Web App URL มาวางในปุ่ม **ซิงก์ / สำรอง** บนหน้าเว็บแอป
