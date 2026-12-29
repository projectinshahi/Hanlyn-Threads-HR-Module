/** Demo master data, taken unchanged from prototype.html. */
/** mix: [designation, category, head count] */
export const DEPARTMENTS = [
  { code: "PRD", name: "Production", mix: [["Production Manager","Management",1],["Line Supervisor","Supervisor",8],["Production Planner","Staff",2],["Contract Tailor","Contract Employee",18],["Sewing Machine Operator","Worker",44],["Cutting Operator","Worker",14],["Ironing & Finishing","Worker",12],["Helper","Worker",7]] },
  { code: "ADM", name: "Administration", mix: [["Admin Manager","Management",1],["Office Executive","Staff",6],["Front Office Executive","Staff",4],["IT Support Executive","Staff",3],["Housekeeping","Worker",4]] },
  { code: "ACC", name: "Accounts", mix: [["Finance Manager","Management",1],["Senior Accountant","Staff",2],["Accountant","Staff",8],["Accounts Assistant","Staff",3]] },
  { code: "HR", name: "Human Resources", mix: [["HR Manager","Management",1],["HR Executive","Staff",3],["Payroll Executive","Staff",2],["HR Assistant","Staff",4]] },
  { code: "SAL", name: "Sales", mix: [["Sales Manager","Management",1],["Sales Executive","Staff",15],["Area Sales Officer","Staff",4],["Sales Coordinator","Staff",2]] },
  { code: "QC", name: "Quality Control", mix: [["QC Manager","Management",1],["QC Supervisor","Supervisor",3],["Quality Inspector","Worker",24]] },
  { code: "WH", name: "Warehouse", mix: [["Warehouse Manager","Management",1],["Store Supervisor","Supervisor",3],["Inventory Executive","Staff",4],["Loader / Packer","Worker",22],["Contract Loader","Contract Employee",8]] },
  { code: "MGT", name: "Management", mix: [["Managing Director","Management",1],["Director – Operations","Management",1],["Director – Finance","Management",1],["General Manager","Management",1],["Chief Merchandiser","Management",1],["Merchandising Manager","Management",2],["Executive Assistant","Staff",3],["Business Analyst","Staff",2]] },
];

export const AREAS = [
  { _id: "AR-01", name: "Main Entrance", floor: "Ground Floor", zone: "Premises gate", active: true },
  { _id: "AR-02", name: "Production Floor", floor: "Ground & First Floor", zone: "Internal", active: true },
  { _id: "AR-03", name: "Administration", floor: "First Floor", zone: "Internal", active: true },
  { _id: "AR-04", name: "Accounts Department", floor: "First Floor", zone: "Internal", active: true },
  { _id: "AR-05", name: "Warehouse", floor: "Ground Floor (Rear Block)", zone: "Premises gate + internal", active: true },
  { _id: "AR-06", name: "Management Office", floor: "Second Floor", zone: "Internal", active: true },
];

export const MACHINES = [
  { _id: "MRG-001", name: "Main Entrance", serial: "ZK-SF460-21A0471", location: "Front Gate, Ground Floor", areaId: "AR-01", floor: "Ground", type: "Face + Fingerprint", role: "Premises Gate", direction: "General Punch", apiDeviceId: "DEV-7F21", status: "Online" },
  { _id: "MRG-002", name: "Production Block", serial: "ZK-K40-22B1180", location: "Production Hall Door", areaId: "AR-02", floor: "Ground", type: "Fingerprint", role: "Internal", direction: "General Punch", apiDeviceId: "DEV-7F22", status: "Online" },
  { _id: "MRG-003", name: "Admin Office", serial: "ZK-MA300-20C0932", location: "Admin Corridor", areaId: "AR-03", floor: "First", type: "RFID Card + PIN", role: "Internal", direction: "General Punch", apiDeviceId: "DEV-7F23", status: "Online" },
  { _id: "MRG-004", name: "Warehouse", serial: "ZK-K40-22B1194", location: "Warehouse Loading Gate", areaId: "AR-05", floor: "Ground", type: "Fingerprint", role: "Premises Gate", direction: "General Punch", apiDeviceId: "DEV-7F24", status: "Sync Error" },
  { _id: "MRG-005", name: "Management Block", serial: "ZK-FV18-23A0057", location: "Second Floor Lobby", areaId: "AR-06", floor: "Second", type: "Face Recognition", role: "Internal", direction: "General Punch", apiDeviceId: "DEV-7F25", status: "Offline" },
  { _id: "MRG-006", name: "Staff Entrance", serial: "ZK-K40-22B1211", location: "Side Gate (Workers)", areaId: "AR-01", floor: "Ground", type: "Fingerprint", role: "Premises Gate", direction: "IN", apiDeviceId: "DEV-7F26", status: "Online" },
  { _id: "MRG-007", name: "Accounts Wing", serial: "ZK-MA300-21C1044", location: "Accounts Door", areaId: "AR-04", floor: "First", type: "RFID Card", role: "Internal", direction: "General Punch", apiDeviceId: "DEV-7F27", status: "Online" },
];

/** Home machine per department */
export const HOME_MACHINE = {"PRD":"MRG-002","QC":"MRG-002","ADM":"MRG-003","HR":"MRG-003","SAL":"MRG-003","ACC":"MRG-007","WH":"MRG-004","MGT":"MRG-005"};

export const SAMPLE_NAMES = ["Arjun Menon","Rahul Kumar","Anjali Nair","Mohammed Shafi","Priya Raj","Sneha Thomas","Vishnu Prasad","Akhil Das","Nikhil Joseph","Fathima Salim"];
export const MALE_FIRST_NAMES = ["Arjun","Rahul","Vishnu","Akhil","Nikhil","Mohammed","Abdul","Anoop","Sreejith","Ajith","Rajesh","Suresh","Manoj","Vinod","Deepak","Sanjay","Arun","Kiran","Jithin","Midhun","Sachin","Rohit","Faisal","Shameer","Nizam","Jaison","Bijoy","Sajan","Harikrishnan","Gokul","Aswin","Amal","Nandu","Rinshad","Irfan","Anas","Shibu","Pradeep","Ramesh","Unnikrishnan","Sarath","Vivek","Jobin","Libin","Shyam"];
export const FEMALE_FIRST_NAMES = ["Anjali","Priya","Sneha","Fathima","Aiswarya","Lakshmi","Divya","Reshma","Sruthi","Athira","Neethu","Meera","Kavya","Nimisha","Shahana","Ayesha","Riya","Anu","Soumya","Bindu","Rekha","Jasna","Ancy","Mariya","Sona","Haritha","Gopika","Swathi","Nasrin","Sabitha","Remya","Deepthi"];
export const LAST_NAMES = ["Menon","Kumar","Nair","Shafi","Raj","Thomas","Prasad","Das","Joseph","Salim","Pillai","Varghese","Kurian","George","Mathew","Krishnan","Rahman","Basheer","Abraham","Jose","Babu","Chandran","Gopal","Haneef","Ibrahim","Mohan","Narayanan","Panicker","Ravi","Sebastian","Unni","Warrier","Antony","Aravind","Philip","Kuttan","Shaji","Ali"];

export const FIXED_HOLIDAYS = [['2026-01-26', 'Republic Day'], ['2026-08-15', 'Independence Day'], ['2026-08-26', 'Thiruvonam'], ['2026-10-02', 'Gandhi Jayanthi'], ['2026-12-25', 'Christmas']];

/** Demo sign-ins. person = designation whose holder gives the account its name. */
export const USERS = [
  { _id: 'U-001', name: 'System Administrator', email: 'admin@mrgarments.com', password: 'Admin@123', role: 'Super Admin' },
  { _id: 'U-002', person: 'HR Manager', email: 'hr@mrgarments.com', password: 'Hr@12345', role: 'HR Manager' },
  { _id: 'U-003', person: 'Managing Director', email: 'md@mrgarments.com', password: 'Mgmt@123', role: 'Management' },
  { _id: 'U-004', person: 'Production Manager', email: 'production.manager@mrgarments.com', password: 'Dept@123', role: 'Department Manager', department: 'PRD', areas: ['AR-02'] },
  { _id: 'U-005', name: 'Auditor (View only)', email: 'viewer@mrgarments.com', password: 'View@123', role: 'Read-only User' },
  { _id: 'U-006', name: 'Payroll Administrator', email: 'payroll@mrgarments.com', password: 'Pay@1234', role: 'Payroll Admin' },
];
