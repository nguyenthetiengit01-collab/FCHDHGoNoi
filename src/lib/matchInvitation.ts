const introductions = [
  ["Hẹn nhau trên sân", "Gác lại công việc một chút, anh em Gò Nổi mình gặp nhau bên trái bóng nhé!"],
  ["Gò Nổi lên sân", "Từ Điện Phong, Điện Trung, Điện Quang vào Sài Gòn, anh em mình vẫn có chung một điểm hẹn trên sân cỏ."],
  ["Đến hẹn lại đá", "Một đường chuyền vừa chân, một tiếng gọi quen bên cánh. Vậy là đủ vui cho một buổi gặp nhau!"],
  ["Lời hẹn sân cỏ", "Có anh em nào lâu rồi chưa gặp đội? Trận này mang giày ra sân, đá bóng rồi cùng hỏi thăm nhau nhé!"],
  ["Cùng ra sân, anh em ơi", "Ở giữa Sài Gòn, nghe tiếng quê mình gọi nhau chuyền bóng là thấy Gò Nổi thật gần."],
] as const;

const invitations = [
  "📣 Bà con mình rảnh ghé sân cổ vũ, cùng tiếp sức cho anh em nhé!",
  "💛 Mời cả nhà ra sân xem bóng đá và gặp lại những người bạn đồng hương.",
  "👏 Anh em đá dưới sân, bà con mình cùng góp tiếng cười bên đường biên nhé!",
  "📣 Bạn nào lần đầu đến với đội cứ ghé chào anh em. Hẹn gặp ở sân!",
];

// Stable across preview, clipboard and roster modes. The two cycles yield 20 combinations.
export function matchInvitation(matchId: number) {
  const index = Math.abs(matchId);
  const [title, opening] = introductions[index % introductions.length];
  return { title, opening, invite: invitations[index % invitations.length] };
}
