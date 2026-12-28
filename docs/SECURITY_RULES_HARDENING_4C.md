# مسودة تشديد قواعد الشحن لـ `4C` (`firestore.rules`)

> **ملاحظة:** هذه المسودة للتوثيق والمراجعة قبل التطبيق في دفعة `4C`، دون تعديل `firestore.rules` حالياً.

## الوضع الحالي في `firestore.rules` (الأسطر 765–786)
المجموعات الأربع التالية ما زالت تستخدم قاعدة عامة `allow read, create, update: if staff();`:
1. `sorting_records`
2. `delivery_notes`
3. `delivery_collections`
4. `shein_shipments`

## القواعد الضيقة المقترحة حسب الدور الدقيق

```javascript
match /sorting_records/{r} {
  allow read: if staff();
  allow create, update: if isManager()
    || hasAnyRole(['sorter', 'consolidator', 'shipping', 'dispatch_manager']);
  allow delete: if isManager()
    || (hasRole('sorter') && resource.data.get('status', '') == 'sorted')
    || (hasRole('consolidator') && resource.data.get('status', '') in ['sorted', 'consolidated'])
    || (hasRole('shipping') && resource.data.get('status', '') == 'assigned');
}

match /delivery_notes/{n} {
  allow read: if staff();
  allow create, update: if isManager()
    || hasAnyRole(['courier', 'driver', 'collector', 'dispatch_manager', 'cs', 'cs_manager']);
  allow delete: if isManager();
}

match /delivery_collections/{d} {
  allow read: if isManager()
    || hasAnyRole(['collector', 'courier', 'driver', 'gov_shipping', 'accountant', 'dispatch_manager']);
  allow create, update: if isManager()
    || hasAnyRole(['collector', 'courier', 'driver', 'gov_shipping', 'accountant', 'dispatch_manager']);
  allow delete: if isManager()
    || (hasAnyRole(['courier', 'driver', 'gov_shipping']) && resource.data.get('accountingApproved', false) == false);
}

match /shein_shipments/{s} {
  allow read: if staff();
  allow create, update: if isManager()
    || hasAnyRole(['divider', 'uploader', 'purchaser', 'dispatch_manager']);
  allow delete: if isManager()
    || (hasRole('divider') && resource.data.get('statusStage', '') == 'division_prep')
    || (hasRole('uploader') && resource.data.get('statusStage', '') == 'ordered');
}
```
