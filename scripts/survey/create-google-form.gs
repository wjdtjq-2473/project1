/**
 * 쿠팡 판매자 재고 관리 설문을 구글 설문지로 자동 생성합니다.
 * 내용: docs/SELLER_SURVEY.md
 *
 * 사용법 (본인 구글 계정에서):
 *   1. https://script.google.com → "새 프로젝트"
 *   2. 이 파일 내용을 전부 붙여넣기 → 저장
 *   3. 위쪽 함수 선택이 createSellerSurvey 인지 확인 → "실행"
 *   4. 권한 허용 → 아래 "실행 로그"에 나온 편집 링크 / 응답 링크 확인
 * 응답은 본인 구글 계정에만 저장됩니다.
 */
function createSellerSurvey() {
  var form = FormApp.create('쿠팡 판매자 재고 관리 설문 (5분)');
  form.setDescription(
    '쿠팡 판매자분들의 재고 관리 고민(품절, 재고 과잉, 발주 수량 정하기)을 조사합니다.\n' +
    '· 소요 시간: 약 5분\n' +
    '· 답변은 통계로만 쓰며, 개인을 알아볼 수 있게 공개하지 않습니다.\n' +
    '· 마지막에 원하시는 분만 선착순 경품(커피 쿠폰)·안내용 연락처를 남길 수 있습니다.'
  );
  form.setCollectEmail(false); // 응답자 이메일 자동 수집 안 함 (동의 없이 개인정보를 받지 않기)
  form.setProgressBar(true);
  form.setConfirmationMessage('응답해 주셔서 감사합니다! 큰 도움이 됩니다.');

  // ── A. 판매 현황 ─────────────────────────────
  form.addSectionHeaderItem().setTitle('A. 판매 현황');
  form.addCheckboxItem()
    .setTitle('1. 쿠팡 판매 방식을 모두 골라 주세요.')
    .setChoiceValues(['판매자배송', '로켓그로스', '로켓배송(공급)'])
    .showOtherOption(true)
    .setRequired(true);
  form.addMultipleChoiceItem()
    .setTitle('2. 판매 중인 상품 수 (옵션 포함)')
    .setChoiceValues(['10개 이하', '11~50개', '51~200개', '200개 초과'])
    .setRequired(true);
  form.addMultipleChoiceItem()
    .setTitle('3. 하루 평균 주문 수')
    .setChoiceValues(['10건 이하', '11~50건', '51~200건', '200건 초과'])
    .setRequired(true);
  form.addCheckboxItem()
    .setTitle('4. 쿠팡 외에 판매하는 곳을 모두 골라 주세요.')
    .setChoiceValues(['없음', '스마트스토어', '자사몰', '오프라인'])
    .showOtherOption(true)
    .setRequired(true);

  // ── B. 지금의 재고 관리 ───────────────────────
  form.addSectionHeaderItem().setTitle('B. 지금의 재고 관리');
  form.addCheckboxItem()
    .setTitle('5. 재고 수량은 주로 어디서 관리하세요?')
    .setHelpText('재고관리 프로그램을 쓰신다면 "기타"에 이름을 적어 주세요.')
    .setChoiceValues(['쿠팡 윙', '엑셀·구글시트', '메모·기억'])
    .showOtherOption(true)
    .setRequired(true);
  form.addMultipleChoiceItem()
    .setTitle('6. 재고 확인·관리에 쓰는 시간 (일주일 기준)')
    .setChoiceValues(['1시간 미만', '1~3시간', '3~7시간', '7시간 이상'])
    .setRequired(true);
  form.addMultipleChoiceItem()
    .setTitle('7. 공급처에 다시 주문할 때 수량은 어떻게 정하세요?')
    .setChoiceValues(['지난번과 비슷하게', '감으로', '판매량을 보고 직접 계산', '프로그램 추천'])
    .showOtherOption(true)
    .setRequired(true);

  // ── C. 최근 경험 ─────────────────────────────
  form.addSectionHeaderItem().setTitle('C. 최근 3개월 경험');
  form.addMultipleChoiceItem()
    .setTitle('8. 지난 3개월 동안 품절 때문에 판매를 놓친 적이 있나요?')
    .setChoiceValues(['없음', '1~2번', '3~5번', '6번 이상'])
    .setRequired(true);
  form.addMultipleChoiceItem()
    .setTitle('9. 지난 3개월 동안 너무 많이 사서 재고가 남은 적이 있나요?')
    .setChoiceValues(['없음', '조금', '꽤 많이', '매우 많이'])
    .setRequired(true);
  form.addParagraphTextItem()
    .setTitle('10. 가장 최근의 품절 또는 재고 과잉 경험을 짧게 적어 주세요. (선택)')
    .setRequired(false);
  form.addParagraphTextItem()
    .setTitle('11. 재고 관리에서 가장 불편한 점 하나를 적어 주세요.')
    .setRequired(true);

  // ── D. 알림과 비용 ───────────────────────────
  form.addSectionHeaderItem().setTitle('D. 알림과 비용');
  form.addMultipleChoiceItem()
    .setTitle('12. 재고 부족 알림을 받는다면 어디가 가장 좋으세요?')
    .setChoiceValues(['카카오톡', '문자', '이메일', '앱 알림', '필요 없음'])
    .setRequired(true);
  form.addMultipleChoiceItem()
    .setTitle('13. 지금 재고 관리에 쓰는 돈 (한 달, 프로그램·외주·인건비 포함)')
    .setChoiceValues(['0원', '1만 원 미만', '1~5만 원', '5~20만 원', '20만 원 이상'])
    .setRequired(true);
  form.addMultipleChoiceItem()
    .setTitle('14. 외부 프로그램에 쿠팡 API 키를 등록하는 것이 걱정되나요?')
    .setChoiceValues(['전혀 걱정 안 됨', '조금 걱정됨', '많이 걱정됨', '잘 모르겠음'])
    .setRequired(true);

  // ── 연락 희망 여부 (섹션 분기) ─────────────────
  form.addPageBreakItem().setTitle('마무리');
  var wantsContact = form.addMultipleChoiceItem()
    .setTitle('15. 선착순 경품(커피 쿠폰)·무료 체험·15분 통화 안내를 받아 보시겠어요?')
    .setRequired(true);

  // 연락을 원하는 분만 보는 마지막 섹션: 동의 → 원하는 것 → 연락처
  var contactPage = form.addPageBreakItem()
    .setTitle('연락처 (선택하신 분만)')
    .setHelpText('아래 동의 후 연락처를 남겨 주세요.');
  form.addMultipleChoiceItem()
    .setTitle('16. 개인정보 수집·이용 동의')
    .setHelpText(
      '· 수집 항목: 이메일 또는 휴대폰 번호\n' +
      '· 이용 목적: 경품 발송, 무료 체험 안내, 통화 일정 연락\n' +
      '· 보관 기간: 목적 달성 후 즉시 삭제 (최대 6개월)\n' +
      '· 동의하지 않으셔도 설문 참여에는 불이익이 없습니다. 동의하지 않으면 연락처를 남기지 마세요.'
    )
    .setChoiceValues(['동의합니다', '동의하지 않습니다'])
    .setRequired(true);
  form.addCheckboxItem()
    .setTitle('17. 원하시는 것을 모두 골라 주세요.')
    .setChoiceValues(['선착순 경품', '무료 체험 안내', '15분 통화'])
    .setRequired(false);
  form.addTextItem()
    .setTitle('18. 연락처 (이메일 또는 휴대폰)')
    .setRequired(false);

  // 15번 답에 따라 이동: "네" → 연락처 섹션, "아니요" → 바로 제출
  wantsContact.setChoices([
    wantsContact.createChoice('네, 연락받을게요', contactPage),
    wantsContact.createChoice('아니요, 여기까지 할게요', FormApp.PageNavigationType.SUBMIT)
  ]);

  var responderUrl = form.getPublishedUrl();
  var shortUrl = responderUrl;
  try {
    shortUrl = form.shortenFormUrl(responderUrl);
  } catch (e) {
    // 단축 실패 시 원래 링크 사용
  }
  Logger.log('편집 링크 (나만 보기): ' + form.getEditUrl());
  Logger.log('응답 링크 (게시글에 붙이기): ' + shortUrl);
}
