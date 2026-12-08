exports.up = async (pgm) => {
  await pgm.db.query(
    `UPDATE permissions
        SET description = 'Reopen an approved or rejected case through an authorized lifecycle transition.'
      WHERE code = 'CASE_REOPEN'`,
  );
};

exports.down = async (pgm) => {
  await pgm.db.query(
    `UPDATE permissions
        SET description = 'Reopen a resolved or archived case when authorized.'
      WHERE code = 'CASE_REOPEN'`,
  );
};
